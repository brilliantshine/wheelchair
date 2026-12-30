'use strict';

// The Settings page against a real server whose models file, models cache and state directory
// are temporary, so nothing here touches ~/.wheelchair/models. The style preview is stubbed in
// the page (page.route) rather than running Claude.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { makeDir, startServer } = require('./helpers/server.js');
const { runDir } = require('../../test-support/run-dir');
const { openPage } = require('./helpers/app-views-setup.js');

test.describe.configure({ mode: 'serial' });

let context;
test.beforeAll(async () => {
  const state = await makeDir('app-settings-state-');
  await fs.writeFile(path.join(state, 'projects.json'), JSON.stringify(['/tmp/proj-alpha', '/tmp/proj-beta']));
  const models = path.join(state, 'models');
  const modelsCache = path.join(state, 'models-cache.json');
  await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
  const server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
  context = { state, server, models };
});
test.afterAll(async () => { await context.server.stop(); });

const KEYS = ['you', 'providers', 'usage', 'models', 'leads', 'threads', 'behavior', 'shared-tools', 'linear', 'updates'];
const TITLES = ['You', 'AI providers', 'Usage and balancing', 'Models', 'Assistant and project leads', 'Threads', 'Agent behavior', 'Shared tools', 'Linear', 'Updates'];
const settings = (page) => page.evaluate(async () => (await fetch('/wheelchair/api/settings', { headers: { 'x-wc-test-probe': '1' } })).json());
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click();
const pills = (page, cell) => page.getByRole('radiogroup', { name: `${cell} effort`, exact: true });
const pill = (page, cell, value) => pills(page, cell).getByRole('radio', { name: value, exact: true });
const checked = (group) => group.locator('[aria-checked="true"]');
const tier = (page, role, name) => page.getByRole('radiogroup', { name: `${role} tier`, exact: true }).getByRole('radio', { name, exact: true });
const noSideScroll = async (page) => {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
};

test.describe('command card expiry', () => {
  test.use({ viewport: { width: 375, height: 812 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('shows the default and all expiry options', async ({ page }) => {
    await openPage(page, context, '/app/settings#threads');
    const select = page.getByLabel('Command card expiry', { exact: true });
    await expect(select).toHaveValue('60');
    await expect(select.locator('option')).toHaveText(['15 minutes', '30 minutes', '1 hour', '4 hours', '24 hours', 'Never']);
    expect(await select.locator('option').evaluateAll((options) => options.map((option) => option.value))).toEqual(['15', '30', '60', '240', '1440', '0']);
    await expect(page.getByText('Waiting Run a command cards expire after this time and clear from Needs you. Changes also apply to cards already waiting.')).toBeVisible();
  });

  test('disables while saving and persists at phone width', async ({ page }) => {
    await openPage(page, context, '/app/settings#threads');
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let received;
    const requestSeen = new Promise((resolve) => { received = resolve; });
    await page.route('**/settings/preferences', async (route) => {
      received(route.request());
      await held;
      await route.continue();
    });
    const select = page.getByLabel('Command card expiry', { exact: true });
    await select.selectOption('240');
    const request = await requestSeen;
    expect(request.method()).toBe('PUT');
    expect(request.postDataJSON()).toEqual({ command_expiry_minutes: 240 });
    await expect(select).toBeDisabled();
    release();
    await expect(select).toBeEnabled();
    await noSideScroll(page);
    await page.reload();
    await expect(select).toHaveValue('240');
    await noSideScroll(page);
  });

  test('restores the saved value when saving fails', async ({ page }) => {
    await openPage(page, context, '/app/settings#threads');
    const select = page.getByLabel('Command card expiry', { exact: true });
    await expect(select).toHaveValue('240');
    await page.route('**/settings/preferences', (route) => route.fulfill({ status: 500, body: 'Save failed' }));
    await select.selectOption('15');
    await expect(select).toBeEnabled();
    await expect(select).toHaveValue('240');
  });
});

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('the nav shows Settings and the route serves', async ({ page }) => {
    await openPage(page, context, '/app/settings');
    const links = page.locator('#app-nav .seg a');
    await expect(links).toHaveText([/Projects/, /Threads/, /Agents/, /Settings/]);
    await expect(page.locator('#app-nav .seg a[aria-current="page"]')).toHaveText('Settings');
    await expect(page.locator('#app-nav .seg .lbl')).toBeVisible();
    await expect(page.locator('#app-nav .seg .gear')).toBeHidden();
    await expect(page.locator('.catview h1')).toHaveText('You');
  });

  test('ten categories in order, kept across a reload through the hash', async ({ page }) => {
    await openPage(page, context, '/app/settings');
    const nav = page.locator('#sections a');
    await expect(nav).toHaveText(TITLES);
    await nav.nth(6).click();
    await expect(page).toHaveURL(/#behavior$/);
    await expect(page.locator('.tpl-list h2')).toHaveText('Behavior templates');
    await page.reload();
    await expect(page.locator('.tpl-list h2')).toBeVisible();
    await expect(page.locator('#sections a[aria-current="page"]')).toHaveText('Agent behavior');
    await nav.nth(0).click();
    await page.reload();
    await expect(page.locator('.catview h1')).toHaveText('You');
    await expect(page.locator('.covers')).not.toContainText('Phone notifications');
  });

  test('the Kimi tab has no effort pills while Claude keeps them', async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    await expect(pills(page, 'Claude standard')).toHaveCount(1);
    await tab(page, 'Kimi Code');
    await expect(page.getByLabel('Kimi Code standard model', { exact: true })).toBeVisible();
    await expect(page.locator('#tier-panel .effort')).toHaveCount(0);
  });

  test('permission controls are removed from settings and defaults are global bypass/unrestricted', async ({ page }) => {
    await openPage(page, context, '/app/settings#threads');
    await expect(page.getByText('Verification defaults', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Permission mode', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('radiogroup', { name: 'Claude and Kimi permission mode', exact: true })).toHaveCount(0);
    await expect(page.getByRole('radiogroup', { name: 'Codex permission mode', exact: true })).toHaveCount(0);
    await expect(page.getByRole('radiogroup', { name: 'Aside access', exact: true })).toHaveCount(0);
    const current = await settings(page);
    expect(current.permission_mode).toBe('bypass');
    expect(current.codex_mode).toBe('unrestricted');
    expect(current.aside_access).toBe('full');
  });

  test('a slashed Kimi alias saves through Other, survives a reload, and other providers refuse a slash', async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    await tab(page, 'Kimi Code');
    const standard = page.getByLabel('Kimi Code standard model', { exact: true });
    await expect(standard).toHaveValue('kimi-code/k3');
    await standard.selectOption('__other');
    await page.getByLabel('Kimi Code standard model, other').fill('kimi-code/a/b');
    await page.getByRole('button', { name: 'Use', exact: true }).click();
    await expect(page.locator('.inline-err')).toBeVisible();
    await page.getByLabel('Kimi Code standard model, other').fill('kimi-code/k3-preview');
    await page.getByRole('button', { name: 'Use', exact: true }).click();
    await expect(page.locator('.note').first()).toHaveText('Saved, applies to new sessions');
    await expect.poll(async () => (await settings(page)).models.kimi.standard.model).toBe('kimi-code/k3-preview');
    await page.reload();
    await tab(page, 'Kimi Code');
    await expect(page.getByLabel('Kimi Code standard model', { exact: true })).toHaveValue('kimi-code/k3-preview');
    await tab(page, 'GPT');
    const light = page.getByLabel('GPT light model', { exact: true });
    await light.selectOption('__other');
    await page.getByLabel('GPT light model, other').fill('gpt/x');
    await page.getByRole('button', { name: 'Use', exact: true }).click();
    await expect(page.locator('.inline-err')).toBeVisible();
  });

  test('editing a table cell saves, and Not used saves null', async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    await tab(page, 'GPT');
    const light = page.getByLabel('GPT light model', { exact: true });
    await expect(light).toHaveValue('gpt-6-luna');
    await light.selectOption('__other');
    await page.getByLabel('GPT light model, other').fill('Bad Name');
    await page.getByRole('button', { name: 'Use', exact: true }).click();
    await expect(page.locator('.inline-err')).toBeVisible();
    await page.getByLabel('GPT light model, other').fill('gpt-6-luna-2');
    await page.getByRole('button', { name: 'Use', exact: true }).click();
    await expect(page.locator('.note').first()).toHaveText('Saved, applies to new sessions');
    await expect(page.getByLabel('GPT light model', { exact: true })).toHaveValue('gpt-6-luna-2');
    expect((await settings(page)).models.gpt.light.model).toBe('gpt-6-luna-2');

    await tab(page, 'Claude');
    await page.getByLabel('Claude standard model', { exact: true }).selectOption('__none');
    await expect(pill(page, 'Claude standard', 'high')).toBeDisabled();
    await expect.poll(async () => (await settings(page)).models.claude.standard).toBeNull();

    await pill(page, 'Claude heavy', 'high').click();
    await expect.poll(async () => (await settings(page)).models.claude.heavy.effort).toBe('high');

    await tier(page, 'Checker', 'Critical').click();
    await expect.poll(async () => (await settings(page)).other_agents.verifier).toBe('critical');

    await page.reload();
    await expect(page.getByLabel('Claude standard model', { exact: true })).toHaveValue('__none');
    await expect(tier(page, 'Checker', 'Critical')).toHaveAttribute('aria-checked', 'true');
  });

  test('effort pills offer each provider its levels and save at once', async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    await expect(page.getByLabel('Claude heavy model', { exact: true })).toBeVisible();
    await expect(pills(page, 'Claude heavy').getByRole('radio')).toHaveText(['CLI default', 'low', 'medium', 'high', 'xhigh', 'max']);
    await tab(page, 'Antigravity (Gemini)');
    await expect(pills(page, 'Antigravity (Gemini) light').getByRole('radio', { name: 'max' })).toBeVisible();
    await tab(page, 'GPT');
    await expect(pills(page, 'GPT standard').getByRole('radio')).toHaveText(['CLI default', 'low', 'medium', 'high', 'xhigh']);
    const request = page.waitForRequest((r) => r.url().endsWith('/api/settings/models') && r.method() === 'PUT');
    await pill(page, 'GPT standard', 'high').click();
    expect((await request).postDataJSON()).toMatchObject({ provider: 'gpt', slot: 'standard', effort: 'high' });
    await expect.poll(async () => (await settings(page)).models.gpt.standard.effort).toBe('high');
    await expect(page.getByRole('tab', { name: 'GPT' })).toHaveAttribute('aria-selected', 'true');
    await page.reload();
    await tab(page, 'GPT');
    await expect(checked(pills(page, 'GPT standard'))).toHaveText('high');
  });

  test('no Lead or Sub-lead pickers remain, and the scout tiers save independently', async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    await expect(page.getByLabel('Claude light model', { exact: true })).toBeVisible();
    await expect(page.getByLabel(/ (sub-)?lead model$/)).toHaveCount(0);
    await expect(checked(page.getByRole('radiogroup', { name: 'Scout tier', exact: true }))).toHaveText('Light');
    await expect(checked(page.getByRole('radiogroup', { name: 'Scout for bigger changes tier', exact: true }))).toHaveText('Standard');
    const request = page.waitForRequest((r) => r.url().endsWith('/api/settings/preferences') && r.method() === 'PUT');
    await tier(page, 'Scout for bigger changes', 'Heavy').click();
    expect((await request).postDataJSON()).toEqual({ other_agents: { 'scout-heavy': 'heavy' } });
    await expect.poll(async () => (await settings(page)).other_agents['scout-heavy']).toBe('heavy');
    expect((await settings(page)).other_agents.scout).toBe('light');
  });

  test('Escalation: default text, Model first, Highest tier Heavy', async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    await expect(page.locator('h2#escalation')).toHaveText('Escalation');
    const text = page.locator('.escalation-text');
    await expect(text).toContainText('up to xhigh');
    await expect(text).toContainText('up to Critical');
    await expect(text).toContainText('Before moving a task to Critical');
    await page.getByRole('radiogroup', { name: 'What steps up first' }).getByRole('radio', { name: 'Model' }).click();
    await expect(text).toContainText('Move up one tier');
    await expect.poll(async () => (await settings(page)).escalation.first).toBe('model');
    await page.reload();
    await expect(page.getByRole('radiogroup', { name: 'What steps up first' }).getByRole('radio', { name: 'Model' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.escalation-text p').nth(1)).toHaveText(/^Move up one tier/);
    await page.getByRole('radiogroup', { name: 'Highest tier' }).getByRole('radio', { name: 'Heavy' }).click();
    await expect(text).not.toContainText('Before moving a task to Critical');
    await expect.poll(async () => (await settings(page)).escalation.max_tier).toBe('heavy');
    // put the defaults back
    await page.getByRole('radiogroup', { name: 'Highest tier' }).getByRole('radio', { name: 'Critical' }).click();
    await page.getByRole('radiogroup', { name: 'What steps up first' }).getByRole('radio', { name: 'Effort' }).click();
    await expect.poll(async () => (await settings(page)).escalation).toEqual({ first: 'effort', max_effort: 'xhigh', max_tier: 'critical', ask_before: 'critical' });
  });

  test('creating and saving a template, marking it in use, and the worker-only switch', async ({ page }) => {
    await openPage(page, context, '/app/settings#behavior');
    await page.getByRole('button', { name: '+ New template' }).click();
    await page.locator('#tname').fill('Careful');
    await expect(page.getByText("When the brief doesn't settle something")).toBeVisible();
    await expect(page.locator('#layer-footer')).toContainText("Nothing overrides layer 1. …except this template's 'Pick, record it, keep going'");
    await expect(page.getByText("can't be turned off")).toHaveCount(0);
    await page.locator('#trole').selectOption('lead');
    await expect(page.getByText("When the brief doesn't settle something")).toHaveCount(0);
    await expect(page.locator('#layer-footer')).not.toContainText('except');
    await expect(page.locator('#layer-lessons')).toContainText('Lessons learned for leads');
    await expect(page.locator('.layers .layer .n')).toHaveText(['1', '2', '3', '4']);
    await page.locator('#trole').selectOption('worker');
    await page.locator('#tunsettled').selectOption('decide');
    await page.getByLabel('Saves after every step').check();
    await page.locator('#tfiles').fill('8');
    await page.locator('#textra').fill('Match the style of the file you are editing.');
    await page.locator('#tscope').selectOption('/tmp/proj-beta');
    await page.locator('#save-template').click();
    await expect(page.locator('.tpl-item[aria-current="true"] .nm')).toHaveText('Careful');
    await expect(page.locator('#using')).toContainText('No workers are using this now');

    await page.getByRole('button', { name: 'Mark in use' }).click();
    await expect(page.locator('.tpl-item[aria-current="true"] .tag')).toContainText('in use');
    const saved = (await settings(page)).templates.find((t) => t.name === 'Careful');
    expect(saved).toMatchObject({ role: 'worker', scope: '/tmp/proj-beta', in_use: true,
      switches: { save_every_step: true, unsettled: 'decide', file_limit: 8, packages: 'ask' } });

    await page.locator('#see-full').click();
    await expect(page.locator('#full-prompt')).toContainText('Careful');
    await expect(page.locator('#full-prompt')).toContainText('Role: worker');
    await expect(page.locator('#full-prompt')).toContainText('Save your work after every step.');
    await expect(page.locator('#full-prompt-caption')).toHaveText('Claude gets this as its starting instructions; GPT, Antigravity and Kimi Code sessions get it as a file, through a short first message that points to it. Lessons marked for one AI or one project reach only agents on that AI or in that project.');
    await expect(page.locator('#full-prompt-caption')).toContainText('Kimi Code');
    await page.locator('#see-full').click();
    await expect(page.locator('#full-prompt-caption')).toHaveCount(1);
    await expect(page.locator('#full-prompt')).toHaveCount(1);

    await page.reload();
    await page.locator('.tpl-item', { hasText: 'Careful' }).click();
    await page.getByRole('button', { name: 'Duplicate' }).click();
    await expect(page.locator('#tname')).toHaveValue('Careful copy');
    await page.getByRole('button', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Really delete' }).click();
    await expect(page.locator('.tpl-item', { hasText: 'Careful copy' })).toHaveCount(0);
    await expect(page.locator('.tpl-item', { hasText: 'Careful' })).toHaveCount(1);

    await page.getByRole('button', { name: '+ New template' }).click();
    await page.locator('#tname').fill('Plain');
    await page.locator('#save-template').click();
    await expect(page.locator('.tpl-item[aria-current="true"] .nm')).toHaveText('Plain');
    await page.getByRole('button', { name: 'Mark in use' }).click();
    await expect(page.locator('.tpl-item[aria-current="true"] .tag')).toContainText('in use');
    const plain = (await settings(page)).templates.find((t) => t.name === 'Plain');
    expect(plain.switches).toMatchObject({ save_every_step: false, full_tests_before_done: false });
    const prompt = await page.evaluate(async () => (await fetch('/wheelchair/api/settings/prompt?role=worker')).json());
    expect(prompt.text).toContain('Do not make an extra save after every step.');
    expect(prompt.text).toContain('Run the tests that fit the change before reporting done.');
  });

  test('a template whose project is gone says so', async ({ page }) => {
    await fs.writeFile(path.join(context.state, 'projects.json'), JSON.stringify(['/tmp/proj-alpha']));
    await openPage(page, context, '/app/settings#behavior');
    await expect(page.locator('.tpl-item', { hasText: 'Careful' }).locator('.tag')).toContainText('project no longer listed');
    await page.locator('.tpl-item', { hasText: 'Careful' }).click();
    await expect(page.locator('#tscope option:checked')).toContainText('project no longer listed');
    await fs.writeFile(path.join(context.state, 'projects.json'), JSON.stringify(['/tmp/proj-alpha', '/tmp/proj-beta']));
  });

  test('the auto-merge switch says Saved, not applies to new sessions, and survives a reload', async ({ page }) => {
    await openPage(page, context, '/app/settings#threads');
    const merge = page.getByRole('radiogroup', { name: 'Merge pull requests when done' });
    await expect(page.getByRole('radiogroup', { name: 'Delete the branch after merging' })).toHaveCount(0);
    await merge.getByRole('radio', { name: 'On' }).click();
    await page.getByRole('radiogroup', { name: 'Delete the branch after merging' }).getByRole('radio', { name: 'On' }).click();
    await expect.poll(async () => (await settings(page)).auto_merge_delete_branch).toBe('on');
    await expect(merge.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.note').first()).toHaveText('Saved');
    await expect.poll(async () => (await settings(page)).auto_merge).toBe('on');
    await page.reload();
    await expect(page.getByRole('radiogroup', { name: 'Merge pull requests when done' }).getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  });

  test('the style saves', async ({ page }) => {
    await openPage(page, context, '/app/settings#you');
    await page.getByRole('radio', { name: 'Thorough' }).click();
    await page.getByRole('radio', { name: 'Always' }).click();
    await page.getByLabel('Technical terms').selectOption('freely');
    await page.getByLabel('Remove load-bearing').click();
    await page.getByLabel('Add a phrase').fill('at the end of the day');
    await page.getByLabel('Add a phrase').press('Enter');
    await page.locator('#style-text').fill('Plain words, please.');
    await page.locator('#save-style').click();
    await expect(page.locator('#style-saved')).toHaveText('Saved');
    const style = (await settings(page)).style;
    expect(style).toEqual({ length: 'thorough', lists: 'always', terms: 'freely',
      never_say: ["It's worth noting", 'at the end of the day'], text: 'Plain words, please.' });
    await page.reload();
    await expect(page.getByRole('radio', { name: 'Thorough' })).toHaveAttribute('aria-checked', 'true');
  });

  test('preview: disabled with a spinner while pending, then the result; nothing is saved', async ({ page }) => {
    await openPage(page, context, '/app/settings#you');
    const before = JSON.stringify((await settings(page)).style);
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let sent = null;
    await page.route('**/api/settings/style/preview', async (route) => {
      sent = route.request().postDataJSON();
      await gate;
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ before: 'x', after: 'The signal can fire twice. Repeats now do nothing.' }) });
    });
    await expect(page.locator('#without-style')).toContainText("It's worth noting");
    await page.getByRole('radio', { name: 'Short' }).click();
    const button = page.locator('#preview');
    await button.click();
    await expect(button).toBeDisabled();
    await expect(button.locator('.spinner')).toBeVisible();
    release();
    await expect(page.locator('#with-style')).toHaveText('The signal can fire twice. Repeats now do nothing.');
    await expect(button).toBeEnabled();
    await expect(button.locator('.spinner')).toHaveCount(0);
    expect(sent.length).toBe('short');
    expect(JSON.stringify((await settings(page)).style)).toBe(before);
  });

  test('a failed preview shows one plain line under the panel', async ({ page }) => {
    await openPage(page, context, '/app/settings#you');
    await page.route('**/api/settings/style/preview', (route) => route.fulfill({
      status: 502, contentType: 'application/json',
      body: JSON.stringify({ error: 'bad gateway', detail: 'Preview failed: Claude is not logged in.' }) }));
    await page.locator('#preview').click();
    await expect(page.locator('#preview-error')).toHaveText('Preview failed: Claude is not logged in.');
    await expect(page.locator('#preview')).toBeEnabled();
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the Settings link shows a gear, is wide enough to tap, and opens Settings', { tag: '@firefox' }, async ({ page }) => {
    await openPage(page, context, '/app/projects');
    const link = page.locator('#app-nav .seg a[href="/wheelchair/app/settings"]');
    await expect(link.locator('.gear')).toBeVisible();
    await expect(link.locator('.gear svg path')).toHaveAttribute('d', /z$/);
    await expect(link.locator('.lbl')).toBeHidden();
    const box = await link.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(24);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await link.click();
    await expect(page).toHaveURL(/\/app\/settings/);
  });

  test('every category fits without scrolling sideways', async ({ page }) => {
    await openPage(page, context, '/app/settings');
    await noSideScroll(page);
    for (const [key, title] of KEYS.map((key, i) => [key, TITLES[i]])) {
      await openPage(page, context, '/app/settings#' + key);
      await expect(page.locator('.catview[data-category="' + key + '"]')).toBeVisible();
      if (key !== 'tools') await expect(page.locator('.catview h1')).toHaveText(title);
      await page.waitForTimeout(200);
      await noSideScroll(page);
    }
  });

  for (const width of [390, 360]) {
    for (const route of ['/app/threads', '/app/settings', '/app/new']) {
      test(`the nav fits ${width}px on ${route}`, { tag: '@firefox' }, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await openPage(page, context, route);
        const boxes = await page.locator('#app-nav').evaluate((nav) => [...nav.children]
          .filter((n) => n.getClientRects().length)
          .map((n) => ({ cls: n.className, ...n.getBoundingClientRect().toJSON() })));
        expect(boxes.length).toBeGreaterThanOrEqual(3);
        for (const b of boxes) {
          expect(b.left, b.cls).toBeGreaterThanOrEqual(0);
          expect(b.right, b.cls).toBeLessThanOrEqual(width);
        }
        const brand = boxes.find((b) => b.cls.split(' ').includes('brand'));
        const seg = boxes.find((b) => b.cls.split(' ').includes('seg'));
        expect(seg.left - brand.right).toBeGreaterThanOrEqual(10);
        if (route === '/app/threads') {
          const add = await page.locator('#new-toggle').boundingBox();
          expect(add.x).toBeGreaterThanOrEqual(0);
          expect(add.x + add.width).toBeLessThanOrEqual(width);
        }
        await noSideScroll(page);
      });
    }
  }

  test('the Escalation section fits a phone and the effort pills stay usable', { tag: '@firefox' }, async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    const section = page.locator('#escalation');
    await section.scrollIntoViewIfNeeded();
    await expect(section).toBeVisible();
    await expect(page.locator('.escalation-text')).toContainText('up to xhigh');
    await expect(page.getByRole('radiogroup', { name: 'Ask me before' })).toBeVisible();
    await page.getByRole('radiogroup', { name: 'Ask me before' }).getByRole('radio', { name: 'Any step up' }).click();
    await expect.poll(async () => (await settings(page)).escalation.ask_before).toBe('any');
    await page.getByRole('radiogroup', { name: 'Ask me before' }).getByRole('radio', { name: 'Critical', exact: true }).click();
    await expect.poll(async () => (await settings(page)).escalation.ask_before).toBe('critical');
    await tab(page, 'GPT');
    const sel = pills(page, 'GPT heavy');
    await sel.scrollIntoViewIfNeeded();
    const box = await sel.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    await noSideScroll(page);
  });

  test('Your name saves and survives a reload, and a too-long name is refused with the typed value kept', async ({ page }) => {
    await openPage(page, context, '/app/settings#you');
    const row = page.locator('.row-line', { hasText: 'Your name' });
    const input = page.getByLabel('Your name', { exact: true });
    await expect(input).toHaveValue('');
    await input.fill('Sam');
    await row.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(row.getByRole('status')).toHaveText('Saved');
    expect((await settings(page)).user_name).toBe('Sam');
    await page.reload();
    await expect(page.getByLabel('Your name', { exact: true })).toHaveValue('Sam');
    await page.evaluate(() => { document.getElementById('user-name').removeAttribute('maxlength'); });
    await page.getByLabel('Your name', { exact: true }).fill('a'.repeat(81));
    await page.locator('.row-line', { hasText: 'Your name' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.row-line', { hasText: 'Your name' }).locator('.inline-err')).toBeVisible();
    expect((await settings(page)).user_name).toBe('Sam');
    await page.getByLabel('Your name', { exact: true }).fill('');
    await page.locator('.row-line', { hasText: 'Your name' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.row-line', { hasText: 'Your name' }).getByRole('status')).toHaveText('Saved');
    expect((await settings(page)).user_name).toBe('');
  });

  test('the Default project folder saves, and a refusal shows under it with the typed value kept', async ({ page }) => {
    await openPage(page, context, '/app/settings#threads');
    const input = page.getByLabel('Default project folder', { exact: true });
    await expect(input).toHaveValue('');
    await input.fill('~/projects');
    await page.locator('.row-line', { hasText: 'Default project folder' }).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.locator('.row-line', { hasText: 'Default project folder' }).getByRole('status')).toHaveText('Saved');
    expect((await settings(page)).default_project_folder).toBe('~/projects');
    await page.reload();
    await expect(page.getByLabel('Default project folder', { exact: true })).toHaveValue('~/projects');
    const again = page.getByLabel('Default project folder', { exact: true });
    await again.fill('relative/path');
    await page.locator('.row-line', { hasText: 'Default project folder' }).getByRole('button', { name: 'Save' }).click();
    const err = page.locator('.row-line', { hasText: 'Default project folder' }).locator('.inline-err');
    await expect(err).toBeVisible();
    await expect(again).toHaveValue('relative/path');
    expect((await settings(page)).default_project_folder).toBe('~/projects');
    await again.fill('');
    await page.locator('.row-line', { hasText: 'Default project folder' }).getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('.row-line', { hasText: 'Default project folder' }).getByRole('status')).toHaveText('Saved');
    expect((await settings(page)).default_project_folder).toBe('');
  });

  test('Settings keeps its accessible name on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 800 });
    await openPage(page, context, '/app/settings');
    await expect(page.getByRole('link', { name: 'Settings', exact: true })).toBeVisible();
    await expect(page.locator('#app-nav .seg .lbl')).toBeHidden();
  });
});

test('picks a lead name list and uploads a custom one in Settings', async ({ page }) => {
  await openPage(page, context, '/app/settings#threads');
  await page.getByLabel('Lead names', { exact: true }).selectOption('nato');
  await expect.poll(async () => (await settings(page)).lead_name_list).toBe('nato');
  await expect(page.getByLabel('Upload lead names')).toBeHidden();
  await page.getByLabel('Lead names', { exact: true }).selectOption('custom');
  await expect(page.getByLabel('Upload lead names')).toBeVisible();
  await page.getByLabel('Upload lead names').setInputFiles({ name: 'names.txt', mimeType: 'text/plain', buffer: Buffer.from('Ada\r\n\nGrace, ada\n') });
  await expect.poll(async () => { const value = await settings(page); return [value.lead_name_list, value.lead_names]; }).toEqual(['custom', ['Ada', 'Grace']]);
  await page.reload();
  await expect(page.getByLabel('Lead names', { exact: true })).toHaveValue('custom');
  await expect(page.locator('.lead-names-custom .note')).toHaveText('2 names: Ada, Grace');
});

test('a quoted CSV upload keeps commas inside names', async ({ page }) => {
  await openPage(page, context, '/app/settings#threads');
  await page.getByLabel('Lead names', { exact: true }).selectOption('custom');
  await page.getByLabel('Upload lead names').setInputFiles({ name: 'names.csv', mimeType: 'text/csv', buffer: Buffer.from('"Ada","Grace, Jr."\n"Say ""Hi"""\n') });
  await expect.poll(async () => (await settings(page)).lead_names).toEqual(['Ada', 'Grace, Jr.', 'Say "Hi"']);
});

test('a later dropdown choice wins over a slow upload save', async ({ page }) => {
  await openPage(page, context, '/app/settings#threads');
  const select = page.getByLabel('Lead names', { exact: true });
  await select.selectOption('custom');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/settings/preferences', async (route) => {
    if (JSON.parse(route.request().postData() || '{}').lead_names) await held;
    await route.continue();
  });
  await page.getByLabel('Upload lead names').setInputFiles({ name: 'names.txt', mimeType: 'text/plain', buffer: Buffer.from('Ada\nGrace\n') });
  await select.selectOption('people');
  release();
  await expect.poll(async () => (await settings(page)).lead_name_list).toBe('people');
  await expect(select).toHaveValue('people');
});

test('a slow upload does not undo a list picked after switching sections', async ({ page }) => {
  await openPage(page, context, '/app/settings#threads');
  const select = page.getByLabel('Lead names', { exact: true });
  await select.selectOption('custom');
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let uploading;
  const sent = new Promise((resolve) => { uploading = resolve; });
  await page.route('**/settings/preferences', async (route) => {
    // Held without blocking the handler, so other saves still go through meanwhile.
    if (JSON.parse(route.request().postData() || '{}').lead_names) { uploading(); held.then(() => route.continue()); return; }
    await route.continue();
  });
  await page.getByLabel('Upload lead names').setInputFiles({ name: 'names.txt', mimeType: 'text/plain', buffer: Buffer.from('Ada\nGrace\n') });
  await sent;
  await page.locator('#sections a[data-section="models"]').click();
  await page.locator('#sections a[data-section="threads"]').click();
  const picked = page.waitForResponse((response) => response.url().includes('/settings/preferences') && JSON.parse(response.request().postData() || '{}').lead_name_list === 'people');
  await select.selectOption('people');
  // The old page sent this straight away; the fixed one waits behind the upload.
  await Promise.race([picked, page.waitForTimeout(1000)]);
  const answered = page.waitForResponse((response) => response.url().includes('/settings/preferences') && JSON.parse(response.request().postData() || '{}').lead_names);
  release();
  await answered;
  await page.waitForTimeout(300);
  await expect.poll(async () => (await settings(page)).lead_name_list).toBe('people');
  await expect(select).toHaveValue('people');
  await page.reload();
  await expect(page.getByLabel('Lead names', { exact: true })).toHaveValue('people');
});

test('picking Custom while another list saves keeps Custom and its file picker', async ({ page }) => {
  await openPage(page, context, '/app/settings#threads');
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lead_names: [], lead_name_list: 'greek' }) }));
  await page.reload();
  const select = page.getByLabel('Lead names', { exact: true });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/settings/preferences', async (route) => {
    if (JSON.parse(route.request().postData() || '{}').lead_name_list === 'nato') await held;
    await route.continue();
  });
  await select.selectOption('nato');
  await select.selectOption('custom');
  const answered = page.waitForResponse((response) => response.url().includes('/settings/preferences'));
  release();
  await answered;
  await page.waitForTimeout(100);
  await expect.poll(async () => (await settings(page)).lead_name_list).toBe('nato');
  await expect(select).toHaveValue('custom');
  await expect(page.getByLabel('Upload lead names')).toBeVisible();
});

const clearLeadNames = async (page) => {
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ lead_names: [], lead_name_list: 'greek' }) }));
  await page.reload();
};

test('Custom picked again during a slow upload and another save stays Custom', async ({ page }) => {
  test.slow();
  await openPage(page, context, '/app/settings#threads');
  await clearLeadNames(page);
  const select = page.getByLabel('Lead names', { exact: true });
  await select.selectOption('custom');
  let release, uploading;
  const held = new Promise((resolve) => { release = resolve; });
  const sent = new Promise((resolve) => { uploading = resolve; });
  await page.route('**/settings/preferences', async (route) => {
    if (JSON.parse(route.request().postData() || '{}').lead_names) { uploading(); held.then(() => route.continue()); return; }
    await route.continue();
  });
  try {
    await page.getByLabel('Upload lead names').setInputFiles({ name: 'names.txt', mimeType: 'text/plain', buffer: Buffer.from('Ada\n') });
    await sent;
    await select.selectOption('nato');
    await select.selectOption('custom');
    release();
    await expect(page.locator('.lead-names-custom .note')).toHaveText('1 name: Ada', { timeout: 15000 });
    await expect(select).toHaveValue('custom');
    await expect(page.getByLabel('Upload lead names')).toBeVisible();
    expect((await settings(page)).lead_name_list).toBe('custom');
  } finally {
    await page.unroute('**/settings/preferences');
  }
});

test('a failed save of another list keeps a later pick of Custom', async ({ page }) => {
  await openPage(page, context, '/app/settings#threads');
  await clearLeadNames(page);
  const select = page.getByLabel('Lead names', { exact: true });
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/settings/preferences', async (route) => {
    await held;
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'unavailable', detail: 'hub unavailable' }) });
  });
  await select.selectOption('nato');
  await select.selectOption('custom');
  const answered = page.waitForResponse((response) => response.url().includes('/settings/preferences'));
  release();
  await answered;
  await page.waitForTimeout(200);
  await expect(select).toHaveValue('custom');
  await expect(page.getByLabel('Upload lead names')).toBeVisible();
});

test('only the newest uploaded file is saved', async ({ page }) => {
  await openPage(page, context, '/app/settings#threads');
  await clearLeadNames(page);
  await page.evaluate(() => {
    const read = File.prototype.text;
    let first = true;
    File.prototype.text = function () {
      if (!first) return read.call(this);
      first = false;
      return new Promise((resolve) => { window.releaseFirstRead = () => resolve(read.call(this)); });
    };
  });
  await page.getByLabel('Lead names', { exact: true }).selectOption('custom');
  const upload = page.getByLabel('Upload lead names');
  await upload.setInputFiles({ name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('Ada\n') });
  await upload.setInputFiles({ name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('Grace\n') });
  await expect.poll(async () => (await settings(page)).lead_names).toEqual(['Grace']);
  await page.evaluate(() => window.releaseFirstRead());
  await page.waitForTimeout(300);
  expect((await settings(page)).lead_names).toEqual(['Grace']);
});

test('the preview panes are unfilled and Visibility is a short track under its label', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, context, '/app/settings#you');
  await expect(page.locator('.pane')).toHaveCount(2);
  const panes = await page.locator('.pane').evaluateAll((els) => els.map((el) => ({ fill: getComputedStyle(el).backgroundColor, line: getComputedStyle(el).borderTopColor })));
  for (const pane of panes) expect(pane).toEqual({ fill: 'rgba(0, 0, 0, 0)', line: panes[0].line });
  const slider = page.getByLabel('Visibility');
  const track = await slider.boundingBox();
  const box = await page.locator('.background-editor .box').boundingBox();
  expect(track.width).toBeLessThan(box.width / 2);
  const value = await slider.locator('xpath=preceding-sibling::span').boundingBox();
  expect(track.y).toBeGreaterThanOrEqual(value.y + value.height - 1);
});

// mockup-phone-you.html: 14px text on 1.45 lines with a line's margin around each paragraph.
test('the preview panes carry the mockup\u2019s text and are its height at 390px', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, context, '/app/settings#you');
  await expect(page.locator('.pane')).toHaveCount(2);
  await page.evaluate(() => document.fonts.ready);
  const text = await page.locator('.pane p').evaluateAll((els) => els.map((el) => {
    const css = getComputedStyle(el);
    return { size: css.fontSize, line: Math.round(parseFloat(css.lineHeight) * 10) / 10, above: css.marginTop, below: css.marginBottom };
  }));
  for (const p of text) expect(p).toEqual({ size: '14px', line: 20.3, above: '14px', below: '14px' });
  // The mockup in the app's own Inter measures 176px and 115px. (Opened as a file it loads no
  // Inter, and its first pane wraps one line more in the fallback font.)
  const heights = await page.locator('.pane').evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
  expect(Math.abs(heights[0] - 176)).toBeLessThanOrEqual(4);
  expect(Math.abs(heights[1] - 115)).toBeLessThanOrEqual(4);
});

test('Models fits at 390px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, context, '/app/settings#models');
  await tab(page, 'Antigravity (Gemini)');
  await expect(page.getByLabel('Antigravity (Gemini) light model', { exact: true })).toBeVisible();
  await noSideScroll(page);
});

async function sharedPickerRoutes(page, saved, lookup) {
  await page.route('**/wheelchair/api/settings', async route => {
    const response = await route.fetch(), body = await response.json();
    await route.fulfill({ response, json: { ...body, saved_dirs: saved } });
  });
  await page.route('**/wheelchair/api/project-tools/read', lookup);
}

test('shared tools picker uses saved projects, resolves in parallel and retains a missing choice', async ({ page }) => {
  const saved = [{ name: 'shared-tools', path: '/tmp/shared-tools', machine: 'hub' }, { name: 'local', path: '/tmp/local', machine: 'remote' }, { name: 'shared-again', path: '/tmp/shared-copy', machine: 'remote' }];
  let pending = 0, parallel = true, release; const gate = new Promise(resolve => { release = resolve; });
  await sharedPickerRoutes(page, saved, async route => {
    const body = route.request().postDataJSON(); expect(body.repo_only).toBe(true);
    if (++pending === 3) release();
    await Promise.race([gate, new Promise(resolve => setTimeout(() => { parallel = false; resolve(); }, 1500))]);
    await route.fulfill({ json: { repo: body.path === '/tmp/local' ? null : 'owner/shared' } });
  });
  await page.route('**/wheelchair/api/new-thread*', route => route.fulfill({ json: { machines: ['hub'], saved: [], found: [{ name: 'found', path: '/found' }], previous: ['/previous'] } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, context, '/app/settings#shared-tools');
  const picker = page.getByLabel('Shared tools project');
  await expect(picker.locator('option')).toContainText(['None', 'shared-tools (hub)', 'local (remote) (no GitHub origin)', 'shared-again (remote)']);
  expect(pending).toBe(3); expect(parallel).toBe(true); await expect(picker.locator('option:disabled')).toHaveCount(1);
  await picker.selectOption('owner/shared');
  await expect.poll(async () => (await settings(page)).shared_tools_repo).toBe('owner/shared');
  await picker.selectOption('');
  await expect.poll(async () => (await settings(page)).shared_tools_repo).toBe(null);
  await page.evaluate(async () => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ shared_tools_repo: 'owner/gone' }) }));
  await page.reload();
  await expect(picker).toHaveValue('owner/gone'); await expect(picker.locator('option[value="owner/gone"]')).toHaveText('owner/gone');
  await picker.selectOption('');
});

test('capture shared tools picker screens', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium' || !process.env.WHEELCHAIR_SCREENSHOTS);
  await sharedPickerRoutes(page, [{ name: 'shared-tools', path: '/tmp/shared-tools', machine: 'hub' }], route => route.fulfill({ json: { repo: 'owner/shared' } }));
  const capture = async name => { const file = path.join(runDir(), name); await page.screenshot({ path: file }); await fs.copyFile(file, path.join(process.env.WHEELCHAIR_SCREENSHOTS, name)); };
  await page.setViewportSize({ width: 390, height: 844 });
  await openPage(page, context, '/app/settings#shared-tools');
  const picker = page.getByLabel('Shared tools project'); await expect(picker).toBeEnabled();
  await picker.selectOption(''); await page.reload(); await expect(picker).toBeEnabled(); await capture('shared-none-phone.png');
  await picker.selectOption('owner/shared'); await expect.poll(async () => (await settings(page)).shared_tools_repo).toBe('owner/shared');
  await page.reload(); await expect(picker).toHaveValue('owner/shared'); await capture('shared-chosen-phone.png'); await picker.selectOption('');
});

test.describe('categories', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  const view = (page, key) => page.locator(`.catview[data-category="${key}"]`);
  const goTo = (page, hash) => page.evaluate((k) => { location.hash = k; }, hash);
  const rename = (page) => page.getByRole('textbox', { name: 'Account name' });
  const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64');

  // Two machines whose harnesses are all missing; `install` answers the status polls.
  async function stubHarnesses(page, install = () => ({ state: 'idle' })) {
    const names = ['claude', 'gpt', 'gemini', 'kimi', 'openrouter'];
    const machine = (name) => ({ name, reachable: true, harnesses: Object.fromEntries(names.map((n) => [n, { installed: false, version: null, signed_in: false, recipe: true }])) });
    await page.route('**/api/harnesses**', (r) => r.fulfill({ json: { switches: Object.fromEntries(names.map((n) => [n, true])), threads_using: {}, machines: [machine('hub'), machine('node-2')], can_start: { machine: 'hub', lead: { ok: true }, worker: { ok: true } } } }));
    await page.route('**/api/machines/*/harnesses/*/install', (r) => r.fulfill({ json: install(r.request().url()) }));
  }
  async function openRename(page) {
    await page.locator('.acct[data-account="default-claude"]').getByRole('button', { name: 'Rename' }).click();
    await rename(page).fill('typed, not saved');
  }

  test('each moved control is in its category', async ({ page }) => {
    await stubHarnesses(page);
    await page.route('**/api/settings/diagram-sensitivity', (r) => r.fulfill({ json: { machines: { hub: { level: 'high', files: [] } } } }));
    await openPage(page, context, '/app/settings#you');
    await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auto_merge: 'on' }) }));
    await page.reload();
    const radios = (name) => page.getByRole('radiogroup', { name, exact: true });
    const found = {
      you: [page.getByRole('textbox', { name: 'Your name' }), page.locator('#style-text'), radios('Diagram sensitivity'), radios('Enter to send'), page.getByLabel('Choose background image')],
      providers: [page.locator('.h-row[data-provider="claude"]'), page.locator('.acct[data-account="default-claude"]')],
      usage: [page.locator('.usage-bars'), page.locator('#bal-save')],
      models: [radios('Checker tier'), page.locator('[data-order="lead_order"]'), page.locator('[data-order="worker_order"]'), page.getByLabel('Claude standard model', { exact: true }), radios('What steps up first'), radios('Personal assistant tier')],
      leads: [radios('Personal assistant'), radios('Project leads')],
      threads: [radios('Tool steps'), radios('Merge pull requests when done'), radios('Delete the branch after merging'), page.getByLabel('Default project folder', { exact: true }), page.getByRole('combobox', { name: 'Lead names' })],
      behavior: [page.getByRole('button', { name: '+ New template' }), page.locator('#export-lessons')],
    };
    for (const [key, controls] of Object.entries(found)) {
      await page.locator(`#sections a[data-section="${key}"]`).click();
      await expect(view(page, key)).toBeVisible();
      for (const control of controls) await expect(control, key).toBeVisible();
    }
    await page.locator('#sections a[data-section="usage"]').click();
    await expect(page.locator('#bal-save')).toBeVisible();
    await expect(page.locator('[data-order]')).toHaveCount(0);
    await expect(page.getByText('Workers try first')).toHaveCount(0);
  });

  test('Diagrams choices show in You', async ({ page }) => {
    await page.route('**/api/settings/diagram-sensitivity', (r) => r.fulfill({ json: { machines: { hub: { level: 'high', files: [] } } } }));
    await openPage(page, context, '/app/settings#models');
    await expect(page.locator('#diagram-choices')).toHaveCount(0);
    await goTo(page, 'you');
    await expect(view(page, 'you').getByRole('radio', { name: /High/ })).toHaveAttribute('aria-checked', 'true');
  });

  test('old keys open the category holding them, and an unknown key opens You', async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    const keys = { harnesses: 'providers', accounts: 'providers', writing: 'you', background: 'you', templates: 'behavior', nonsense: 'you', 'templates/lessons/nobody': 'you', constructor: 'you' };
    for (const [old, key] of Object.entries(keys)) {
      await goTo(page, 'models');
      await expect(view(page, 'models')).toBeVisible();
      await goTo(page, old);
      await expect(view(page, key), old).toBeVisible();
      await expect(page.locator('#sections a[aria-current="page"]')).toHaveAttribute('data-section', key);
      await expect(page).toHaveURL(new RegExp(`#${old}$`));
    }
  });

  test("both lesson addresses open that role's editor", async ({ page }) => {
    for (const [address, role] of [['behavior/lessons/reviewer', 'Reviewer'], ['templates/lessons/worker', 'Worker']]) {
      await openPage(page, context, '/app/settings#models');
      await goTo(page, address);
      await expect(page.locator('.lessons-edit h2')).toHaveText('Lessons learned · ' + role);
      await openPage(page, context, '/app/settings#' + address);
      await expect(page.locator('.lessons-edit h2')).toHaveText('Lessons learned · ' + role);
    }
    await goTo(page, 'behavior/lessons/mapper');
    await expect(page.locator('.lessons-edit h2')).toHaveText('Lessons learned · Mapper');
  });

  test("the researcher lesson address opens the researcher's editor", async ({ page }) => {
    await openPage(page, context, '/app/settings#models');
    await goTo(page, 'behavior/lessons/researcher');
    await expect(view(page, 'behavior')).toBeVisible();
    await expect(page.locator('.lessons-edit h2')).toHaveText('Lessons learned · Researcher');
    await openPage(page, context, '/app/settings#behavior/lessons/researcher');
    await page.reload();
    await expect(page.locator('.lessons-edit h2')).toHaveText('Lessons learned · Researcher');
    await expect(page.locator('.lessons-edit')).toContainText('No lessons for researchers right now.');
  });

  test('on a phone no hash lists the categories, and ‹ Settings returns to the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page, context, '/app/settings');
    const list = page.locator('.category-list');
    const back = page.getByRole('link', { name: /Settings$/ }).and(page.locator('.back'));
    await expect(list).toBeVisible();
    await expect(list.locator('strong')).toHaveText(TITLES);
    await expect(page.locator('.catview')).toBeHidden();
    await expect(page.locator('#sections')).toBeHidden();
    await expect(page.locator('.back')).toBeHidden();
    await noSideScroll(page);
    await list.getByRole('link', { name: /^Threads/ }).click();
    await expect(view(page, 'threads')).toBeVisible();
    await expect(list).toBeHidden();
    await back.click();
    await expect(list).toBeVisible();
    await expect(view(page, 'you')).toBeHidden();
    await page.goBack();
    await expect(view(page, 'threads')).toBeVisible();
    await openPage(page, context, '/app/settings#models');
    await expect(list).toBeHidden();
    await back.click();
    await expect(list).toBeVisible();
    await expect(page.locator('.catview')).toBeHidden();
  });

  test('crossing the phone width rebuilds nothing', async ({ page }) => {
    await stubHarnesses(page);
    await openPage(page, context, '/app/settings#providers');
    await openRename(page);
    await page.setViewportSize({ width: 899, height: 844 });
    await expect(page.locator('#sections')).toBeHidden();
    await expect(page.locator('.back')).toBeVisible();
    await expect(rename(page)).toHaveValue('typed, not saved');
    await page.setViewportSize({ width: 900, height: 844 });
    await expect(page.locator('#sections')).toBeVisible();
    await expect(page.locator('.back')).toBeHidden();
    await expect(rename(page)).toHaveValue('typed, not saved');

    await openPage(page, context, '/app/settings');
    await expect(view(page, 'you')).toBeVisible();
    await expect(page.locator('.category-list')).toBeHidden();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.category-list')).toBeVisible();
    await expect(view(page, 'you')).toBeHidden();
    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(view(page, 'you')).toBeVisible();
    await expect(page.locator('.category-list')).toBeHidden();
  });

  test('switching the Harnesses machine keeps an open account rename', async ({ page }) => {
    await stubHarnesses(page);
    await openPage(page, context, '/app/settings#providers');
    await expect(page.locator('.h-row')).toHaveCount(5);
    await openRename(page);
    await page.getByLabel('Machine', { exact: true }).selectOption('node-2');
    await expect(page.getByLabel('Machine', { exact: true })).toHaveValue('node-2');
    await expect(page.locator('.h-row')).toHaveCount(5);
    await expect(rename(page)).toHaveValue('typed, not saved');
  });

  test('an install progress tick keeps an open account rename', async ({ page }) => {
    let ticks = 0;
    await stubHarnesses(page, (url) => (url.includes('/claude/') ? { state: 'running', output_tail: `tick ${++ticks}` } : { state: 'idle' }));
    await openPage(page, context, '/app/settings#providers');
    const tail = page.locator('.h-row[data-provider="claude"] .h-tail');
    await expect(tail).toContainText('tick');
    await openRename(page);
    const seen = ticks;
    await expect(tail).toHaveText(`tick ${seen + 1}`, { timeout: 8000 });
    await expect(rename(page)).toHaveValue('typed, not saved');
  });

  test('saving a background keeps text typed in Writing style', async ({ page }) => {
    await openPage(page, context, '/app/settings#you');
    await page.locator('#style-text').fill('typed, not saved');
    // A phrase not yet added lives only in the page: rebuilding Writing style would drop it.
    await page.getByLabel('Add a phrase').fill('half a phrase');
    await expect.poll(() => page.evaluate(() => window.wcBackground.current().metadata !== null)).toBe(true);
    await page.getByLabel('Choose background image').setInputFiles({ name: 'one.png', mimeType: 'image/png', buffer: PNG });
    const editor = page.locator('.background-editor');
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByRole('status')).toHaveText('Saved');
    await expect(page.locator('#style-text')).toHaveValue('typed, not saved');
    await expect(page.getByLabel('Add a phrase')).toHaveValue('half a phrase');
    await editor.getByRole('button', { name: 'Remove background' }).click();
    await editor.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(editor.getByRole('status')).toHaveText('Saved');
    await expect(page.locator('#style-text')).toHaveValue('typed, not saved');
  });

  test('the phone list keeps the hidden background editor until You is reopened', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page, context, '/app/settings#you');
    const editor = page.locator('.background-editor');
    const visibility = editor.getByLabel('Visibility');
    const save = editor.getByRole('button', { name: 'Save', exact: true });
    await expect(editor.getByLabel('Choose background image')).toBeEnabled();
    await editor.getByLabel('Choose background image').setInputFiles({ name: 'one.png', mimeType: 'image/png', buffer: PNG });
    await save.click();
    await expect(editor.getByRole('status')).toHaveText('Saved');
    await expect(visibility).toHaveValue('35');

    await page.locator('.back').click();
    const you = page.locator('.cat-link[data-category="you"]');
    await expect(you).toBeVisible();
    await expect(editor).toBeHidden();
    const hiddenNode = await editor.elementHandle();
    const updated = await page.evaluate(async () => {
      const { revision, image_id } = window.wcBackground.current().metadata;
      const response = await fetch('/wheelchair/api/settings/background', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ revision, image_id, opacity: 42 }),
      });
      await window.wcBackground.refresh();
      return response.ok;
    });
    expect(updated).toBe(true);
    await expect(page.locator('.background-layer')).toHaveCSS('opacity', '0.42');
    const sameEditor = (el) => el.isConnected && el === document.querySelector('.background-editor');
    expect.soft(await hiddenNode.evaluate(sameEditor), 'editor after refresh').toBe(true);
    await you.click();
    await expect(editor).toBeVisible();
    await expect(visibility).toHaveValue('42');

    // The restore event used by pageshow must also leave the hidden editor in place.
    await page.locator('.back').click();
    await expect(you).toBeVisible();
    const beforeRestore = await editor.elementHandle();
    await page.evaluate(() => window.dispatchEvent(new Event('backgroundrestore')));
    expect.soft(await beforeRestore.evaluate(sameEditor), 'editor after restore').toBe(true);
    await you.click();
    await expect(editor).toBeVisible();
    await expect(visibility).toHaveValue('42');
    await editor.getByRole('button', { name: 'Remove background' }).click();
    await save.click();
    await expect(editor.getByRole('status')).toHaveText('Saved');
  });
});

test.describe('one place for sign-in, usage and each draft', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  const NAMES = ['claude', 'gpt', 'gemini', 'kimi', 'openrouter'];
  const goTo = (page, hash) => page.evaluate((k) => { location.hash = k; }, hash);
  const group = (page, p) => page.locator(`.prov-group[data-provider="${p}"]`);
  const row = (page, p) => page.locator(`.h-row[data-provider="${p}"]`);
  const acct = (page, id) => page.locator(`.acct[data-account="${id}"]`);
  const allOn = () => Object.fromEntries(NAMES.map((n) => [n, true]));

  // One signed-out default account per provider shown, as the hub's /usage would answer.
  function usageBody(state = 'signed_out', machines = ['hub'], reading = null) {
    const one = (provider, label) => ({ label, left: null, accounts: [{ id: `default-${provider}`, provider, name: 'default', plan: 'unknown', weight: 1, paused: false, machines: Object.fromEntries(machines.map((m) => [m, state])), reading, next: false, reason: '', live_sessions: 0 }] });
    return { providers: { claude: one('claude', 'Claude'), gpt: one('gpt', 'GPT') } };
  }
  // Codex is installed and, unless `signedIn()` says otherwise, signed out on every machine.
  function harnessBody({ machines = ['hub'], signedIn = () => false, switches = allOn() } = {}) {
    const rowFor = (n) => ({ installed: n === 'gpt', version: n === 'gpt' ? '1' : null, signed_in: n === 'gpt' && signedIn(), recipe: true });
    return { switches, threads_using: {}, machines: machines.map((name) => ({ name, reachable: true, harnesses: Object.fromEntries(NAMES.map((n) => [n, rowFor(n)])) })), can_start: { machine: 'hub', lead: { ok: true }, worker: { ok: true } } };
  }
  const idle = (page) => page.route('**/api/machines/*/harnesses/*/install', (r) => r.fulfill({ json: { state: 'idle' } }));
  async function patchSettings(page, patch) {
    await page.route('**/api/settings', async (r) => {
      try { await r.fulfill({ json: { ...await (await r.fetch()).json(), ...patch() } }); } catch { await r.abort().catch(() => {}); }
    });
  }

  test("Harnesses' sign-in link opens the account cards' sign-in for the Harnesses machine", { tag: '@firefox' }, async ({ page }) => {
    const machines = ['hub', 'node-2'];
    const posts = [];
    await idle(page);
    await page.route('**/api/harnesses**', (r) => r.fulfill({ json: harnessBody({ machines }) }));
    await page.route('**/api/usage', (r) => r.fulfill({ json: usageBody('signed_out', machines) }));
    await page.route('**/api/accounts/*/signin', (r) => { posts.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]); return r.fulfill({ json: {} }); });
    await page.route('**/api/accounts/*/signin/*', (r) => r.fulfill({ json: { state: 'waiting', url: 'https://example.test/login' } }));
    await openPage(page, context, '/app/settings#providers');
    await page.getByLabel('Machine', { exact: true }).selectOption('node-2');
    const link = row(page, 'gpt').getByRole('link', { name: 'Sign in Codex' });
    await expect(link).toHaveAttribute('href', '#providers');
    await expect(row(page, 'gpt').getByRole('button', { name: /Sign in/ })).toHaveCount(0);
    await expect(page.locator('.signin-card')).toHaveCount(0);
    expect(posts).toEqual([]);
    await link.click();
    const card = group(page, 'gpt').locator('.signin-card');
    await expect(card).toContainText('Sign in default on node-2');
    await expect(card.getByRole('link', { name: 'https://example.test/login' })).toBeVisible();
    await expect(group(page, 'gpt')).toBeInViewport();
    await expect(page.locator('.signin-card')).toHaveCount(1);
    expect(posts).toEqual([['/wheelchair/api/accounts/default-gpt/signin', { machine: 'node-2' }]]);
    // The 30-second repaint of Accounts keeps the card where it is.
    await goTo(page, 'usage');
    await goTo(page, 'providers');
    await expect(group(page, 'gpt').locator('.signin-card')).toContainText('node-2');
  });

  test('account cards show one usage line and no usage bars', { tag: '@firefox' }, async ({ page }) => {
    const hour = (n) => new Date(Date.now() + n * 3600000).toISOString();
    const reading = { at: hour(0), five_hour: { used: 42, resets_at: hour(2) }, week: { used: 61, resets_at: hour(60) } };
    await page.route('**/api/usage', (r) => r.fulfill({ json: usageBody('signed_in', ['hub'], reading) }));
    await openPage(page, context, '/app/settings#providers');
    const card = acct(page, 'default-claude');
    await expect(card.locator('.acct-usage')).toHaveCount(1);
    await expect(card.locator('.acct-usage')).toHaveText(/^5-hour 42% used · week 61% used · as of [^·]+$/);
    await expect(card.locator('.win, .meter, .bar, meter, progress')).toHaveCount(0);
    await expect(card).not.toContainText('resets');
    const lines = await card.locator('.acct-usage').evaluate((el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight || '20'));
    expect(lines).toBeLessThan(1.5);
  });

  test('the account card and the table show the freshest weekly window; null hides it and absent is the snapshot', async ({ page }) => {
    const hour = (n) => new Date(Date.now() + n * 3600000).toISOString();
    const body = usageBody('signed_in', ['hub'], { at: hour(-5), five_hour: { used: 42, resets_at: hour(2) }, week: { used: 61, resets_at: hour(60) } });
    const [a] = body.providers.claude.accounts;
    a.weekly = { used: 90, resets_at: hour(60) };
    body.providers.claude.accounts.push({ ...a, id: 'cleared', name: 'Cleared', weekly: null }, { ...a, id: 'old', name: 'Old' });
    delete body.providers.claude.accounts[2].weekly;
    await page.route('**/api/usage', (r) => r.fulfill({ json: body }));
    await openPage(page, context, '/app/settings#providers');
    await expect(acct(page, 'default-claude').locator('.acct-usage')).toHaveText(/^5-hour 42% used \(as of [^)]+\) · week 90% used$/);
    await expect(acct(page, 'cleared').locator('.acct-usage')).toHaveText(/^5-hour 42% used \(as of [^)]+\)$/);
    await expect(acct(page, 'old').locator('.acct-usage')).toHaveText(/^5-hour 42% used · week 61% used · as of [^·]+$/);
    await goTo(page, 'usage');
    const claude = page.locator('.usage-prov[data-provider="claude"]');
    await claude.locator('.usage-toggle').click();
    const week = (id) => claude.locator(`tr[data-account="${id}"] td[data-label="Week used"]`);
    await expect(week('default-claude')).toHaveText('90%');
    await expect(week('cleared')).toHaveText('–');
    await expect(week('old')).toHaveText('61%');
  });

  test('the per-account table draws a bar for each window and account cards draw none', { tag: '@firefox' }, async ({ page }) => {
    const hour = (n) => new Date(Date.now() + n * 3600000).toISOString();
    const body = usageBody('signed_in', ['hub'], { at: hour(0), five_hour: { used: 42, resets_at: hour(2) }, week: { used: 61, resets_at: hour(60) } });
    body.providers.claude.left = 0.39;
    body.providers.claude.accounts.push({ ...body.providers.claude.accounts[0], id: 'spare', name: 'Spare', reading: { at: hour(0), five_hour: { used: 88, resets_at: hour(-1) } } });
    await page.route('**/api/usage', (r) => r.fulfill({ json: body }));
    await openPage(page, context, '/app/settings#usage');
    const claude = page.locator('.usage-prov[data-provider="claude"]');
    await claude.locator('.usage-toggle').click();
    const bar = (id, label) => claude.locator(`tr[data-account="${id}"] td[data-label="${label}"] .meter`);
    const share = (locator) => locator.evaluate((el) => Math.round(100 * el.firstElementChild.getBoundingClientRect().width / el.getBoundingClientRect().width));
    for (const [id, label, n, name] of [['default-claude', '5-hour used', 42, '5-hour'], ['default-claude', 'Week used', 61, 'week'], ['spare', '5-hour used', 0, '5-hour']]) {
      await expect(bar(id, label)).toHaveAttribute('aria-label', `${n}% of the ${name} window used`);
      expect(await bar(id, label).evaluate((el) => el.getBoundingClientRect().width)).toBe(90);
      expect(await share(bar(id, label))).toBe(n);
      await expect(claude.locator(`tr[data-account="${id}"] td[data-label="${label}"]`)).toHaveText(`${n}%`);
    }
    await expect(bar('spare', 'Week used')).toHaveCount(0);
    await page.evaluate(() => { location.hash = 'providers'; });
    await expect(acct(page, 'default-claude')).toContainText('42% used');
    await expect(page.locator('.acct .meter, .acct .bar')).toHaveCount(0);
  });

  test('Harnesses answering while a button below is pressed does not move it from under the press', { tag: '@firefox' }, async ({ page }) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await idle(page);
    await page.route('**/api/harnesses**', async (r) => { await held; await r.fulfill({ json: harnessBody() }); });
    await page.route('**/api/usage', (r) => r.fulfill({ json: usageBody() }));
    await openPage(page, context, '/app/settings#providers');
    // The browser's own scroll anchoring would sometimes hide a missing hold.
    await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
    await expect(acct(page, 'default-claude')).toBeVisible();
    await page.locator('.add-account').last().click();
    const cancel = page.locator('.add-form').getByRole('button', { name: 'Cancel' });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    expect(await page.locator('[data-block="harnesses"]').evaluate((el) => el.getBoundingClientRect().bottom)).toBeLessThan(0);
    const box = await cancel.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    release();
    await expect(page.locator('.h-row')).toHaveCount(5);
    expect(Math.abs((await cancel.boundingBox()).y - box.y)).toBeLessThan(2);
    await page.mouse.up();
    await expect(page.locator('.add-form')).toHaveCount(0);
  });

  test('Harnesses answering during Send code keeps the sign-in card in place', { tag: '@firefox' }, async ({ page }) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const codes = [];
    const usage = usageBody();
    usage.providers.openrouter = {
      ...usage.providers.claude,
      label: 'OpenRouter',
      accounts: [{ ...usage.providers.claude.accounts[0], id: 'default-openrouter', provider: 'openrouter' }],
    };
    await idle(page);
    await page.route('**/api/harnesses**', async (route) => { await held; await route.fulfill({ json: harnessBody() }); });
    await page.route('**/api/usage', (route) => route.fulfill({ json: usage }));
    await page.route('**/api/accounts/default-openrouter/signin', (route) => route.fulfill({ json: {} }));
    await page.route('**/api/accounts/default-openrouter/signin/hub', (route) =>
      route.fulfill({ json: { state: 'waiting', wantsCode: true } }));
    await page.route('**/api/accounts/default-openrouter/signin/hub/code', (route) => {
      codes.push(route.request().postDataJSON().code);
      return route.fulfill({ status: 409, json: { error: 'The sign-in screen has moved on.' } });
    });
    await openPage(page, context, '/app/settings#providers');
    await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
    await acct(page, 'default-openrouter').getByRole('button', { name: 'Sign in default on hub' }).click();
    const card = page.locator('.signin-card');
    const key = card.getByPlaceholder('Paste your OpenRouter key');
    const send = card.getByRole('button', { name: 'Send code' });
    await key.fill('sk-or-test-1');
    await send.click();
    await expect(card.getByRole('button', { name: 'Start again' })).toBeVisible();
    await key.fill('sk-or-test-2');
    const harnesses = page.locator('[data-block="harnesses"]');
    expect(await harnesses.evaluate((el) => {
      const navBottom = document.getElementById('app-nav').getBoundingClientRect().bottom;
      window.scrollBy(0, el.getBoundingClientRect().bottom - navBottom - 24);
      return el.getBoundingClientRect().bottom > navBottom;
    })).toBe(true);
    await expect(send).toBeInViewport();
    const box = await send.boundingBox();
    const cardNode = await card.elementHandle();
    const keyNode = await key.elementHandle();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    const focused = await page.evaluateHandle(() => document.activeElement);
    release();
    await expect(page.locator('.h-row')).toHaveCount(5);
    const after = await send.boundingBox();
    const preserved = await cardNode.evaluate((el, { field, focus }) => ({
      card: el === document.querySelector('.signin-card'),
      field: field === el.querySelector('input[type="password"]'),
      focus: focus === document.activeElement,
      key: field.value,
    }), { field: keyNode, focus: focused });
    await page.mouse.up();
    await expect.poll(() => codes).toEqual(['sk-or-test-1', 'sk-or-test-2']);
    expect(Math.abs(after.y - box.y)).toBeLessThan(2);
    expect(after.x).toBe(box.x);
    expect(preserved).toEqual({ card: true, field: true, focus: true, key: 'sk-or-test-2' });
  });

  test('the balancing Save sends no provider order and updates the reserve label', async ({ page }) => {
    const saved = [];
    await patchSettings(page, () => ({ harnesses: allOn(), lead_order: ['claude', 'gpt', 'any'], leave: 10, reserved_provider: 'Claude' }));
    await page.route('**/api/settings/balancing', (r) => { const body = r.request().postDataJSON(); saved.push(body); return r.fulfill({ json: { ...body, reserved_provider: 'GPT' } }); });
    await page.route('**/api/usage', (r) => r.fulfill({ json: usageBody('signed_in', ['hub']) }));
    await openPage(page, context, '/app/settings#usage');
    await expect(page.locator('#bal-save-lead')).toHaveAttribute('aria-label', 'Save Claude for leads');
    await page.locator('#bal-leave').fill('33');
    await page.locator('#bal-save').click();
    await expect(page.locator('#bal-save-lead')).toHaveAttribute('aria-label', 'Save GPT for leads');
    await expect(page.locator('.balancing')).toContainText('when GPT has less than this left');
    await expect(page.locator('.balancing')).toContainText('Held back when GPT runs short');
    await expect(page.locator('#bal-leave')).toHaveValue('33');
    expect(Object.keys(saved[0]).sort()).toEqual(['held_back', 'leave', 'margin', 'notify_below', 'save_for_leads', 'within']);
  });

  test('the Researchers tick saves held_back.researcher and leaves the other roles alone', async ({ page }) => {
    await openPage(page, context, '/app/settings#usage');
    const box = page.getByRole('checkbox', { name: 'Researchers', exact: true });
    const before = (await settings(page)).held_back;
    expect(before.researcher).toBe(true);
    await expect(box).toBeChecked();
    await box.uncheck();
    await page.locator('#bal-save').click();
    await expect.poll(async () => (await settings(page)).held_back).toEqual({ ...before, researcher: false });
    await page.reload();
    await expect(box).not.toBeChecked();
    // put the default back
    await box.check();
    await page.locator('#bal-save').click();
    await expect.poll(async () => (await settings(page)).held_back).toEqual(before);
  });

  test('opening Usage and balancing re-reads the reserved provider and keeps what was typed', async ({ page }) => {
    let reserved = 'Claude';
    await patchSettings(page, () => ({ leave: 10, reserved_provider: reserved }));
    await openPage(page, context, '/app/settings#usage');
    await page.locator('#bal-leave').fill('33');
    await goTo(page, 'models');
    await expect(page.locator('#bal-leave')).toHaveCount(0);
    reserved = 'GPT';
    await goTo(page, 'usage');
    await expect(page.locator('#bal-save-lead')).toHaveAttribute('aria-label', 'Save GPT for leads');
    await expect(page.locator('.balancing')).toContainText('Save GPT for leads');
    await expect(page.locator('.balancing')).toContainText('when GPT has less than this left');
    await expect(page.locator('.balancing')).toContainText('Held back when GPT runs short');
    await expect(page.locator('#bal-leave')).toHaveValue('33');
  });

  test('turning a harness on shows its account cards, waiting while an account edit is open', async ({ page }) => {
    const switches = { ...allOn(), gpt: false, claude: false };
    await idle(page);
    await page.route('**/api/harnesses**', (r) => r.fulfill({ json: harnessBody({ switches }) }));
    await patchSettings(page, () => ({ harnesses: { ...switches } }));
    await page.route('**/api/usage', (r) => r.fulfill({ json: usageBody() }));
    await page.route('**/api/settings/harnesses/*', (r) => { switches[r.request().url().split('/').pop()] = r.request().postDataJSON().enabled; return r.fulfill({ json: { harnesses: { ...switches } } }); });
    await openPage(page, context, '/app/settings#providers');
    await expect(row(page, 'gpt')).toBeVisible();
    await expect(group(page, 'gpt')).toHaveCount(0);
    await page.getByLabel('Use Codex').click();
    await expect(group(page, 'gpt').locator('.acct[data-account="default-gpt"]')).toBeVisible();
    await expect(page.locator('.catview h1')).toHaveText('AI providers');

    await acct(page, 'default-gpt').getByRole('button', { name: 'Rename' }).click();
    const name = page.getByRole('textbox', { name: 'Account name' });
    await name.fill('typed, not saved');
    await page.getByLabel('Use Claude Code').click();
    await expect(page.getByLabel('Use Claude Code')).toBeChecked();
    await expect(row(page, 'claude').getByRole('button', { name: 'Install Claude Code' })).toBeVisible();
    await expect(name).toHaveValue('typed, not saved');
    await expect(group(page, 'claude')).toHaveCount(0);
    await acct(page, 'default-gpt').getByRole('button', { name: 'Cancel' }).click();
    await expect(group(page, 'claude')).toHaveCount(1);
  });

  // The hub keeps each machine's answer for a while: only a fresh harness read renews what
  // both /harnesses and /usage say.
  test('after an account sign-in, Harnesses and the account card show the new status', async ({ page }) => {
    let machine = false; let kept = false; let hold = null; let release = null; let heldAnswered = false;
    await idle(page);
    await page.route('**/api/harnesses**', async (r) => {
      if (r.request().url().includes('fresh=1')) { await new Promise((done) => setTimeout(done, 300)); kept = machine; }
      await r.fulfill({ json: harnessBody({ signedIn: () => kept }) });
    });
    await page.route('**/api/usage', async (r) => {
      const body = usageBody(kept ? 'signed_in' : 'signed_out');
      const wait = hold; hold = null;
      if (wait) await wait;
      await r.fulfill({ json: body });
      if (wait) heldAnswered = true;
    });
    await page.route('**/api/accounts/default-gpt/signin', (r) => r.fulfill({ json: {} }));
    await page.route('**/api/accounts/default-gpt/signin/hub', (r) => { machine = true; return r.fulfill({ json: { state: 'done', logged_in: true } }); });
    await openPage(page, context, '/app/settings#providers');
    const state = acct(page, 'default-gpt').locator('li[data-machine="hub"] .mstate');
    await expect(state).toHaveText('signed out');
    await expect(row(page, 'gpt').locator('.h-state')).toHaveText('Installed · 1');
    // A reading asked for before the sign-in, and answered after it, must not undo it.
    hold = new Promise((done) => { release = done; });
    await goTo(page, 'usage');
    await expect.poll(() => hold === null).toBe(true);
    // Coming back reads Harnesses afresh; let that finish so it cannot stand in for the sign-in's.
    const entered = page.waitForResponse((res) => res.url().includes('/harnesses?fresh=1'));
    await goTo(page, 'providers');
    await entered;
    await acct(page, 'default-gpt').getByRole('button', { name: 'Sign in default on hub' }).click();
    await expect(row(page, 'gpt').locator('.h-state')).toHaveText('Signed in · 1', { timeout: 8000 });
    await expect(state).toHaveText('signed in');
    release();
    await expect.poll(() => heldAnswered).toBe(true);
    await page.waitForTimeout(300);
    await expect(state).toHaveText('signed in');
  });

  test('pausing and adding an account reload the Harnesses status', async ({ page }) => {
    let paused = false; let added = false;
    await idle(page);
    await page.route('**/api/harnesses**', (r) => r.fulfill({ json: harnessBody({ signedIn: () => !paused || added }) }));
    await page.route('**/api/usage', (r) => r.fulfill({ json: usageBody('signed_in') }));
    await page.route('**/api/settings/accounts/default-gpt', (r) => { paused = true; return r.fulfill({ json: {} }); });
    await page.route('**/api/settings/accounts', (r) => { added = true; return r.fulfill({ status: 201, json: { id: 'spare' } }); });
    await openPage(page, context, '/app/settings#providers');
    const status = row(page, 'gpt').locator('.h-state');
    await expect(status).toHaveText('Signed in · 1');
    await acct(page, 'default-gpt').getByRole('button', { name: 'Pause' }).click();
    await expect(status).toHaveText('Installed · 1');
    await page.locator('.prov-group[data-provider="gpt"] .add-account').click();
    await expect(page.locator('#add-provider')).toHaveValue('gpt');
    await page.locator('#add-name').fill('Spare');
    await page.locator('.add-form button[type="submit"]').click();
    await expect(status).toHaveText('Signed in · 1');
  });

  test('duplicate account names under one provider qualify row and sign-in labels and invoke exact pair', async ({ page }, testInfo) => {
    const machines = ['hub', 'node-2'];
    const posts = [];
    const accounts = [
      { id: 'work-a', provider: 'gpt', name: 'Work', plan: 'unknown', weight: 1, paused: false },
      { id: 'work-b', provider: 'gpt', name: 'Work', plan: 'unknown', weight: 1, paused: false },
      { id: 'claude-work', provider: 'claude', name: 'Work', plan: 'unknown', weight: 1, paused: false },
    ];
    await idle(page);
    await patchSettings(page, () => ({
      accounts: accounts.map((a) => ({
        ...a,
        display_name: a.provider === 'gpt' ? `${a.name} (${a.id})` : a.name,
      })),
    }));
    await page.route('**/api/harnesses**', (r) => r.fulfill({ json: harnessBody({ machines }) }));
    await page.route('**/api/usage', (r) => r.fulfill({
      json: {
        providers: {
          claude: {
            label: 'Claude',
            left: null,
            accounts: [{ ...accounts[2], machines: { hub: 'signed_out', 'node-2': 'signed_in' }, reading: null, next: false, reason: '', live_sessions: 0 }],
          },
          gpt: {
            label: 'GPT',
            left: null,
            accounts: [
              { ...accounts[0], machines: { hub: 'signed_out', 'node-2': 'signed_in' }, reading: null, next: false, reason: '', live_sessions: 0 },
              { ...accounts[1], machines: { hub: 'signed_out', 'node-2': 'signed_out' }, reading: null, next: false, reason: '', live_sessions: 0 },
            ],
          },
        },
      },
    }));
    await page.route('**/api/accounts/*/signin', (r) => {
      posts.push([new URL(r.request().url()).pathname, r.request().postDataJSON()]);
      return r.fulfill({ json: {} });
    });
    await page.route('**/api/accounts/*/signin/*', (r) => r.fulfill({ json: { state: 'waiting', url: 'https://example.test/login' } }));

    await openPage(page, context, '/app/settings#providers');

    await expect(acct(page, 'work-a').locator('.acct-name')).toHaveText('Work (work-a)');
    await expect(acct(page, 'work-b').locator('.acct-name')).toHaveText('Work (work-b)');
    await expect(acct(page, 'claude-work').locator('.acct-name')).toHaveText('Work');

    await expect(acct(page, 'work-a').getByRole('button', { name: 'Sign in Work (work-a) on hub' })).toBeVisible();
    const targetBtn = acct(page, 'work-b').getByRole('button', { name: 'Sign in Work (work-b) on node-2' });
    await expect(targetBtn).toBeVisible();

    await acct(page, 'work-b').getByRole('button', { name: 'Rename' }).click();
    await expect(acct(page, 'work-b').getByLabel('Account name')).toHaveValue('Work');
    await acct(page, 'work-b').getByRole('button', { name: 'Cancel' }).click();

    await targetBtn.click();
    const card = page.locator('.signin-card');
    await expect(card).toHaveAttribute('data-account', 'work-b');
    await expect(card).toContainText('Sign in Work (work-b) on node-2');
    await expect(card.getByRole('link', { name: 'https://example.test/login' })).toBeVisible();
    expect(posts).toEqual([['/wheelchair/api/accounts/work-b/signin', { machine: 'node-2' }]]);

    await page.screenshot({ path: testInfo.outputPath('duplicate-accounts-signin.png') });
  });
});

test('shared keys follow machine, show refusals and reload on revision conflicts', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route('**/wheelchair/api/new-thread*', route => route.fulfill({ json: { machine: 'hub', machines: ['hub', 'node-2'] } }));
  let revision = 1, saves = 0;
  const reads = [];
  await page.route('**/wheelchair/api/shared-keys/*', async route => {
    const action = new URL(route.request().url()).pathname.split('/').pop(), body = route.request().postDataJSON();
    if (action === 'read') {
      reads.push(body.machine);
      return route.fulfill({ json: { revision, keys: body.machine === 'hub' ? [
        { name: 'MAPS_TOKEN', stored: true, folder_usable: false, reason: 'value too short', tools: ['maps'] },
        { name: 'WEATHER_TOKEN', stored: false, folder_usable: null, tools: ['weather'] },
      ] : [], notes: body.machine === 'node-2' ? ["couldn't read the shared tools: no copy"] : [] } });
    }
    if (++saves === 1) return route.fulfill({ status: 400, json: { outcome: 'refused', reason: 'value too short' } });
    if (saves === 2) { revision = 2; return route.fulfill({ status: 409, json: { outcome: 'refused', reason: 'changed elsewhere, reload' } }); }
    return route.fulfill({ json: { outcome: 'saved', revision: ++revision, keys: [] } });
  });
  await openPage(page, context, '/app/settings#shared-tools');
  await expect(page.getByLabel('Shared tools project')).toBeEnabled();
  const row = page.locator('[data-key="MAPS_TOKEN"]');
  await expect(row).toContainText("can't be used by folder tools: value too short");
  await expect(row).toContainText('used by maps');
  await row.getByLabel('Value for MAPS_TOKEN').fill('short');
  await row.getByRole('button', { name: 'Replace' }).click();
  await expect(row.getByRole('alert')).toHaveText('value too short');
  await row.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'changed elsewhere, reload' })).toBeVisible();
  await page.getByLabel('Machine', { exact: true }).selectOption('node-2');
  await expect(page.getByText("couldn't read the shared tools: no copy")).toBeVisible();
  expect(reads).toContain('node-2');
});

test('shared key saves from two tabs use the read revision and reload the stale tab', async ({ page }) => {
  const second = await page.context().newPage();
  let revision = 1;
  const writes = [];
  for (const tab of [page, second]) {
    await tab.route('**/wheelchair/api/new-thread*', route => route.fulfill({ json: { machine: 'hub', machines: ['hub'] } }));
    await tab.route('**/wheelchair/api/shared-keys/*', async route => {
      const action = new URL(route.request().url()).pathname.split('/').pop();
      const body = route.request().postDataJSON();
      if (action === 'read') return route.fulfill({ json: { revision, keys: [{ name: 'TOKEN', stored: revision > 1, tools: ['maps'] }], notes: [] } });
      writes.push(body);
      if (body.revision !== revision) return route.fulfill({ status: 409, json: { outcome: 'refused', reason: 'changed elsewhere, reload' } });
      return route.fulfill({ json: { outcome: 'saved', revision: ++revision, keys: [] } });
    });
    await openPage(tab, context, '/app/settings#shared-tools');
    await expect(tab.locator('[data-key="TOKEN"]')).toBeVisible();
  }
  for (const tab of [page, second]) {
    const row = tab.locator('[data-key="TOKEN"]');
    await row.getByLabel('Value for TOKEN').fill('abcdefgh');
    await row.getByRole('button', { name: 'Set', exact: true }).click();
    if (tab === page) await expect(row.locator('.pt-chip')).toHaveText('set');
    else await expect(tab.getByRole('alert').filter({ hasText: 'changed elsewhere, reload' })).toBeVisible();
  }
  expect(writes.map(body => body.revision)).toEqual([1, 1]);
  await expect(second.locator('[data-key="TOKEN"] .pt-chip')).toHaveText('set');
  await second.close();
});

// Antigravity's levels, from a fake `agy` and its own pins file.
test.describe('Antigravity levels', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  let agy;
  const ALL = ['CLI default', 'low', 'medium', 'high', 'xhigh', 'max'];
  const THREE = ['CLI default', 'low', 'medium', 'high'];
  const FOUR = [...THREE, 'xhigh'];

  test.beforeAll(async () => {
    const state = await makeDir('app-settings-agy-');
    const models = path.join(state, 'models');
    const modelsCache = path.join(state, 'models-cache.json');
    await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
    const group = (base, name, levels) => levels.map((level) => [`${base}-${level.toLowerCase()}`, `${name} (${level})`]);
    const listing = [
      ...group('gemini-4-hydrogen', 'Gemini 4 Hydrogen', ['Low', 'Medium', 'High', 'XHigh']),
      ...group('gemini-3.8-flash', 'Gemini 3.8 Flash', ['Low', 'Medium', 'High']),
      ['gemini-base', 'Gemini Base'],
    ];
    const fake = path.join(state, 'agy');
    await fs.writeFile(fake, `#!/bin/sh\nprintf '${listing.map(([id, name]) => `${id}\\t${name}\\n`).join('')}'\n`, { mode: 0o755 });
    const server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: fake, WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
    agy = { state, server, models };
  });
  test.afterAll(async () => { await agy.server.stop(); });

  const model = (page) => page.getByLabel('Antigravity (Gemini) light model', { exact: true });
  const effort = (page) => pills(page, 'Antigravity (Gemini) light');
  const levels = (page) => effort(page).getByRole('radio');
  const chosen = (page) => checked(effort(page));
  const setEffort = (page, value) => pill(page, 'Antigravity (Gemini) light', value).click();
  const saved = async (page) => (await settings(page)).models.gemini.light;
  async function open(page, pin) {
    await fs.rm(agy.models + '.v2', { force: true });
    await fs.writeFile(agy.models, `gemini.light = ${pin}\n`);
    await openPage(page, agy, '/app/settings#models');
    await tab(page, 'Antigravity (Gemini)');
    await expect(model(page)).toBeVisible();
  }
  async function other(page, value) {
    await model(page).selectOption('__other');
    await page.getByLabel('Antigravity (Gemini) light model, other').fill(value);
    await page.getByRole('button', { name: 'Use', exact: true }).click();
  }

  test('effort choices are the chosen model\'s levels, and a level it has is kept', async ({ page }) => {
    await open(page, 'gemini-3.8-flash @medium');
    await expect(model(page).locator('option:checked')).toHaveText('Gemini 3.8 Flash · gemini-3.8-flash');
    await expect(levels(page)).toHaveText(THREE);
    await model(page).selectOption('gemini-4-hydrogen');
    await expect(levels(page)).toHaveText(FOUR);
    await expect(chosen(page)).toHaveText('medium');
    await expect.poll(() => saved(page)).toEqual({ model: 'gemini-4-hydrogen', effort: 'medium' });
  });

  test('effort resets to CLI default when the new model lacks the level', async ({ page }) => {
    await open(page, 'gemini-4-hydrogen @xhigh');
    await expect(chosen(page)).toHaveText('xhigh');
    await model(page).selectOption('gemini-3.8-flash');
    await expect(levels(page)).toHaveText(THREE);
    await expect(chosen(page)).toHaveText('CLI default');
    await expect.poll(() => saved(page)).toEqual({ model: 'gemini-3.8-flash', effort: null });
    await expect(page.locator('.inline-err')).toHaveCount(0);
  });

  test('effort is disabled at CLI default for a model with no levels', async ({ page }) => {
    await open(page, 'gemini-3.8-flash @high');
    await expect(levels(page).first()).toBeEnabled();
    await model(page).selectOption('gemini-base');
    await expect(levels(page)).toHaveText(['CLI default']);
    await expect(levels(page)).toBeDisabled();
    await expect.poll(() => saved(page)).toEqual({ model: 'gemini-base', effort: null });
    await expect(page.locator('.inline-err')).toHaveCount(0);
  });

  test('effort offers every level for a typed model with unknown levels', async ({ page }) => {
    await open(page, 'gemini-3.8-flash @high');
    await other(page, 'gemini-9');
    await expect(levels(page)).toHaveText(ALL);
    await expect(chosen(page)).toHaveText('high');
    await expect(levels(page).first()).toBeEnabled();
    await expect.poll(() => saved(page)).toEqual({ model: 'gemini-9', effort: 'high' });
  });

  test('effort comes from a member id typed through Other', async ({ page }) => {
    await open(page, 'gemini-4-hydrogen @high');
    await other(page, 'gemini-3.8-flash-low');
    await expect(model(page)).toHaveValue('gemini-3.8-flash');
    await expect(chosen(page)).toHaveText('low');
    await expect(levels(page)).toHaveText(THREE);
    await expect.poll(() => saved(page)).toEqual({ model: 'gemini-3.8-flash', effort: 'low' });
  });

  test('effort save redraws the saved cell from a fresh read of the settings', async ({ page }) => {
    await open(page, 'gemini-3.8-flash @low');
    await expect(model(page).locator('option[value="gemini-new"]')).toHaveCount(0);
    await page.route('**/api/settings', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.model_options.gemini.push({ value: 'gemini-new', label: 'Newly listed', efforts: ['low'] });
      await route.fulfill({ response, json: body });
    });
    await setEffort(page, 'high');
    await expect(model(page).locator('option[value="gemini-new"]')).toHaveCount(1);
    await expect(page.getByText('Saved; the list could not be refreshed')).toHaveCount(0);
    // Another cell is left as drawn, and takes the new list the next time it is drawn.
    const other = page.getByLabel('Antigravity (Gemini) standard model', { exact: true });
    await expect(other.locator('option[value="gemini-new"]')).toHaveCount(0);
    await pill(page, 'Antigravity (Gemini) standard', 'low').click();
    await expect(other.locator('option[value="gemini-new"]')).toHaveCount(1);
  });

  test('effort save leaves the drafts typed in other cells', async ({ page }) => {
    await open(page, 'gemini-3.8-flash @low');
    const drafts = [['Antigravity (Gemini) heavy model', 'agy-draft-heavy'], ['Antigravity (Gemini) critical model', 'agy-draft-critical']];
    for (const [label, text] of drafts) {
      await page.getByLabel(label, { exact: true }).selectOption('__other');
      await page.getByLabel(`${label}, other`).fill(text);
    }
    await page.route('**/api/settings', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.model_options.gemini.push({ value: 'gemini-new', label: 'Newly listed', efforts: ['low'] });
      await route.fulfill({ response, json: body });
    });
    await setEffort(page, 'high');
    await expect(model(page).locator('option[value="gemini-new"]')).toHaveCount(1);
    for (const [label, text] of drafts) {
      await expect(page.getByLabel(`${label}, other`)).toHaveValue(text);
      await expect(page.getByLabel(label, { exact: true })).toHaveValue('__other');
    }
  });

  test('effort saves made while the list is still being re-read each get the fresh list', async ({ page }) => {
    await open(page, 'gemini-3.8-flash @low');
    const held = [];
    await page.route('**/api/settings', (route) => { held.push(route); });
    await setEffort(page, 'high');
    await expect.poll(() => held.length).toBe(1);
    await pill(page, 'Antigravity (Gemini) standard', 'low').click();
    await expect.poll(() => held.length).toBe(2);
    for (const route of held) {
      const response = await route.fetch();
      const body = await response.json();
      body.model_options.gemini.push({ value: 'gemini-new', label: 'Newly listed', efforts: ['low'] });
      await route.fulfill({ response, json: body });
    }
    await expect(model(page).locator('option[value="gemini-new"]')).toHaveCount(1);
    await expect(page.getByLabel('Antigravity (Gemini) standard model', { exact: true }).locator('option[value="gemini-new"]')).toHaveCount(1);
  });

  test('effort stays saved, and says so, when the list cannot be re-read after a save', async ({ page }) => {
    await open(page, 'gemini-3.8-flash @low');
    await page.route('**/api/settings', (route) => route.abort());
    await setEffort(page, 'high');
    await expect(page.locator('[data-cell="tiers:gemini:light"]').getByText('Saved; the list could not be refreshed', { exact: true })).toBeVisible();
    await expect(chosen(page)).toHaveText('high');
    await expect(page.locator('.inline-err')).toHaveCount(0);
    await expect(page.locator('.note').first()).toHaveText('Saved, applies to new sessions');
    await page.unroute('**/api/settings');
    expect((await saved(page)).effort).toBe('high');
  });

  test('authoritative .v2 pins override legacy bytes and preserve wrong-family choice visibly', async ({ page }) => {
    await fs.writeFile(agy.models, 'gemini.light = gemini-3.8-flash @low\n');
    await fs.writeFile(agy.models + '.v2', 'gemini.light = gemini-4-hydrogen @medium\ngemini.heavy = orchestrator\n');
    await openPage(page, agy, '/app/settings#models');
    await tab(page, 'Antigravity (Gemini)');
    await expect(model(page)).toHaveValue('gemini-4-hydrogen');
    await expect(chosen(page)).toHaveText('medium');
    await expect(page.getByLabel('Antigravity (Gemini) heavy model', { exact: true })).toHaveValue('orchestrator');
  });
});

test.describe('Models: tiers, ladders and notices', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  let own;
  test.beforeEach(async () => {
    const state = await makeDir('app-settings-models-');
    const models = path.join(state, 'models');
    const cache = path.join(state, 'models-cache.json');
    await fs.writeFile(cache, JSON.stringify({ models: [] }));
    const server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: cache } });
    own = { state, server, models, cache };
  });
  test.afterEach(async () => { await own.server.stop(); });

  const call = (page, route, body) => page.evaluate(async ([r, b]) => {
    const res = await fetch('/wheelchair/api' + r, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    if (!res.ok) throw new Error(r + ' ' + res.status + ' ' + await res.text());
  }, [route, body]);
  // Claude, GPT and Antigravity on, with ladders that differ from each other.
  async function seed(page) {
    await openPage(page, own, '/app/settings#you');
    for (const provider of ['kimi', 'openrouter']) await call(page, `/settings/harnesses/${provider}`, { enabled: false });
    await call(page, '/settings/balancing', { lead_order: ['claude', 'gpt', 'any'], worker_order: ['gpt', 'claude', 'gemini'] });
  }
  const open = async (page) => { await page.goto(`${own.server.url}/app/settings#models`); await page.reload(); await expect(page.locator('.m-agent')).toHaveCount(11); };
  const row = (page, role) => page.locator(`.m-agent[data-row="${role}"]`);
  const preview = (page, role) => row(page, role).locator('.m-preview');
  const disclosure = (page, role) => row(page, role).locator('details.m-order');
  const mode = (page, role, name) => disclosure(page, role).getByRole('radio', { name, exact: true });
  const items = (list) => list.locator('li > span');
  const orders = async (page) => (await settings(page)).provider_orders;

  test('eleven roles in order, each tier saving at once with its model preview following', async ({ page }) => {
    await seed(page);
    await open(page);
    await expect(page.locator('.m-agent .m-role')).toHaveText(['Leads', 'Sub-leads', 'Plan reviewers', 'Checker', 'Code mapping', 'Mockups', 'Research', 'Scout', 'Scout for bigger changes', 'Personal assistant', 'Project leads']);
    await expect(page.locator('[data-block="agents"] .m-box > *').nth(4)).toContainText('Reviewers and checkers');
    await expect(row(page, 'scout')).toContainText("Runs on the lead's or sub-lead's provider");
    await expect(row(page, 'scout-heavy')).toContainText("Runs on the sub-lead's provider");
    await expect(disclosure(page, 'scout')).toHaveCount(0);
    await expect(disclosure(page, 'scout-heavy')).toHaveCount(0);
    const models = (await settings(page)).models;
    // The preview follows the role's ladder order: Lead for Leads, Worker for the reviewers.
    await expect(preview(page, 'lead')).toHaveText(new RegExp(`^Claude: ${models.claude.heavy.model}.* · GPT: ${models.gpt.heavy.model}.* · Antigravity \\(Gemini\\): `));
    await expect(preview(page, 'reviewer')).toHaveText(new RegExp(`^GPT: ${models.gpt.heavy.model}`));
    for (const [role, title] of [['lead', 'Leads'], ['sub-lead', 'Sub-leads'], ['reviewer', 'Plan reviewers'], ['verifier', 'Checker'], ['mapper', 'Code mapping'], ['designer', 'Mockups'], ['researcher', 'Research'], ['scout', 'Scout'], ['scout-heavy', 'Scout for bigger changes'], ['assistant', 'Personal assistant'], ['project-lead', 'Project leads']]) {
      const before = (await settings(page)).other_agents[role];
      const next = before === 'critical' ? 'Light' : 'Critical';
      await tier(page, title, next).click();
      await expect(tier(page, title, next)).toHaveAttribute('aria-checked', 'true');
      await expect.poll(async () => (await settings(page)).other_agents[role]).toBe(next.toLowerCase());
      await expect(preview(page, role)).toContainText(`Claude: ${models.claude.critical.model}`);
    }
    // A model edit reaches every preview on that tier, and a "Not used" provider is left out.
    await page.getByLabel('Claude critical model', { exact: true }).selectOption('__none');
    await expect(preview(page, 'lead')).not.toContainText('Claude');
    await expect(preview(page, 'lead')).toContainText('GPT');
    await pill(page, 'Claude heavy', 'low').click();
    await tier(page, 'Leads', 'Heavy').click();
    await expect(preview(page, 'lead')).toContainText(`Claude: ${models.claude.heavy.model} (low)`);
    await call(page, '/settings/preferences', { provider_orders: { mapper: ['claude'] } });
    await open(page);
    await expect(preview(page, 'mapper')).toHaveText('No provider set for this tier');
  });

  test('Research defaults to Light and the Worker order, and saves a new tier and order', async ({ page }) => {
    await seed(page);
    await open(page);
    await expect(row(page, 'researcher').locator('.m-role')).toHaveText('Research');
    await expect(tier(page, 'Research', 'Light')).toHaveAttribute('aria-checked', 'true');
    await expect(disclosure(page, 'researcher').locator('summary')).toContainText('Default: Worker');
    await tier(page, 'Research', 'Standard').click();
    await expect.poll(async () => (await settings(page)).other_agents.researcher).toBe('standard');
    await disclosure(page, 'researcher').locator('summary').click();
    await mode(page, 'researcher', 'Default: Lead').click();
    await expect.poll(async () => (await orders(page)).researcher).toBe('lead');
    await open(page);
    await expect(tier(page, 'Research', 'Standard')).toHaveAttribute('aria-checked', 'true');
    await expect(disclosure(page, 'researcher').locator('summary')).toContainText('Default: Lead');
  });

  test('a refused tier or ladder save puts the choice back and says why on its row', async ({ page }) => {
    await seed(page);
    await open(page);
    await page.route('**/api/settings/preferences', (r) => r.fulfill({ status: 400, json: { error: 'refused here' } }));
    await tier(page, 'Checker', 'Light').click();
    await expect(row(page, 'verifier').getByRole('alert')).toHaveText('refused here');
    await expect(tier(page, 'Checker', 'Heavy')).toHaveAttribute('aria-checked', 'true');
    await disclosure(page, 'mapper').locator('summary').click();
    await mode(page, 'mapper', 'Custom').click();
    await expect(row(page, 'mapper').getByRole('alert')).toHaveText('refused here');
    await expect(mode(page, 'mapper', 'Default: Worker')).toHaveAttribute('aria-checked', 'true');
    await expect(disclosure(page, 'mapper').locator('summary')).toContainText('Default: Worker');
    expect((await orders(page)).mapper).toBe('worker');
  });

  test('a role ladder shows its default, starts Custom from it and saves each edit while staying open', async ({ page }) => {
    await seed(page);
    await open(page);
    const lead = disclosure(page, 'lead');
    await expect(lead.locator('summary')).toContainText('Default: Lead');
    await lead.locator('summary').click();
    await expect(lead.locator('.order-resolved')).toHaveText('Uses Lead ladder: Claude → GPT → any');
    await expect(lead).toContainText('Applies to new threads');
    await mode(page, 'lead', 'Default: Worker').click();
    await expect(lead.locator('.order-resolved')).toHaveText('Uses Worker ladder: GPT → Claude → Antigravity (Gemini)');
    await expect.poll(async () => (await orders(page)).lead).toBe('worker');
    await mode(page, 'lead', 'Default: Lead').click();
    await expect.poll(async () => (await orders(page)).lead).toBe('lead');
    // Lead family: Custom copies the Lead ladder as it is, any tail included.
    await mode(page, 'lead', 'Custom').click();
    await expect.poll(async () => (await orders(page)).lead).toEqual(['claude', 'gpt', 'any']);
    await expect(lead).toHaveAttribute('open', '');
    await expect(lead.getByRole('checkbox')).toBeChecked();
    await lead.getByRole('button', { name: 'Move Claude down' }).click();
    await expect(items(lead)).toHaveText(['GPT', 'Claude']);
    await expect(lead.locator('summary')).toContainText('Custom: GPT → Claude → any');
    await lead.getByRole('button', { name: '+ Antigravity (Gemini)' }).click();
    await lead.getByRole('button', { name: 'Leave GPT out' }).click();
    await lead.getByRole('checkbox').uncheck();
    await expect.poll(async () => (await orders(page)).lead).toEqual(['claude', 'gemini']);
    await expect(lead).toHaveAttribute('open', '');
    await expect(preview(page, 'lead')).not.toContainText('GPT');
    await lead.getByRole('button', { name: 'Leave Claude out' }).click();
    await expect(lead.getByRole('button', { name: /^Leave .* out$/ })).toHaveCount(0);

    // Worker family: from the Lead ladder the any tail is spelled out, and there is no tail box.
    await lead.locator('summary').focus();
    await page.keyboard.press('Escape');
    await expect(lead).not.toHaveAttribute('open', '');
    await disclosure(page, 'reviewer').locator('summary').click();
    await expect(disclosure(page, 'reviewer')).not.toContainText('Applies to new threads');
    await mode(page, 'reviewer', 'Default: Lead').click();
    await expect.poll(async () => (await orders(page)).reviewer).toBe('lead');
    await mode(page, 'reviewer', 'Custom').click();
    await expect.poll(async () => (await orders(page)).reviewer).toEqual(['claude', 'gpt', 'gemini']);
    await expect(disclosure(page, 'reviewer').getByRole('checkbox')).toHaveCount(0);
    await mode(page, 'reviewer', 'Default: Worker').click();
    await mode(page, 'reviewer', 'Custom').click();
    await expect.poll(async () => (await orders(page)).reviewer).toEqual(['gpt', 'claude', 'gemini']);

    // Assistants use the same row, with the tail.
    await disclosure(page, 'assistant').locator('summary').click();
    await expect(disclosure(page, 'reviewer')).not.toHaveAttribute('open', '');
    await mode(page, 'assistant', 'Custom').click();
    await expect(disclosure(page, 'assistant').getByRole('checkbox')).toBeChecked();
    await disclosure(page, 'assistant').getByRole('button', { name: 'Move GPT up' }).click();
    await expect.poll(async () => (await orders(page)).assistant).toEqual(['gpt', 'claude', 'any']);
  });

  test('a custom order keeps a switched-off provider where it was saved', async ({ page }) => {
    await seed(page);
    await call(page, '/settings/preferences', { provider_orders: { mapper: ['claude', 'kimi', 'gpt'] } });
    await open(page);
    await expect(disclosure(page, 'mapper').locator('summary')).toContainText('Custom: Claude → GPT');
    await disclosure(page, 'mapper').locator('summary').click();
    await disclosure(page, 'mapper').getByRole('button', { name: 'Move GPT up' }).click();
    await expect.poll(async () => (await orders(page)).mapper).toEqual(['gpt', 'kimi', 'claude']);
  });

  test('removing an enabled provider keeps two switched-off ones in their order', async ({ page }) => {
    await seed(page);
    const full = ['claude', 'gpt', 'gemini', 'kimi', 'openrouter'];
    await call(page, '/settings/balancing', { lead_order: full, worker_order: full });
    await open(page);
    for (const key of ['lead_order', 'worker_order']) {
      await page.locator(`[data-order="${key}"]`).getByRole('button', { name: 'Leave Claude out' }).click();
      await expect.poll(async () => (await settings(page))[key]).toEqual(['gpt', 'gemini', 'kimi', 'openrouter']);
    }
  });

  test('at 900px with every provider on and a custom ladder, the preview stays readable', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await openPage(page, own, '/app/settings#models');
    await expect(page.getByRole('tab')).toHaveCount(6);
    await disclosure(page, 'mapper').locator('summary').click();
    await mode(page, 'mapper', 'Custom').click();
    await expect(disclosure(page, 'mapper').locator('summary')).toContainText('Custom: ');
    await expect.poll(async () => Array.isArray((await orders(page)).mapper)).toBe(true);
    for (const box of await page.locator('.m-preview').all()) expect((await box.boundingBox()).width).toBeGreaterThanOrEqual(200);
    await noSideScroll(page);
    // The page can clip what sticks out without scrolling, so check each provider tab's edges too.
    for (const name of ['Claude', 'GPT', 'Antigravity (Gemini)', 'Antigravity (third party)', 'Kimi Code', 'OpenRouter']) {
      await tab(page, name);
      const outside = await page.evaluate(() => [...document.querySelectorAll('[data-block] button, [data-block] select, [data-block] summary')]
        .filter((el) => el.offsetParent && el.getBoundingClientRect().right > el.closest('[data-block]').getBoundingClientRect().right + 1)
        .map((el) => el.textContent.trim()));
      expect(outside).toEqual([]);
    }
    // At the mockup's width each row stays on one line.
    await page.setViewportSize({ width: 1280, height: 900 });
    for (const role of ['lead', 'mapper']) {
      const id = await row(page, role).locator('.m-id').boundingBox();
      const controls = await row(page, role).locator('.m-controls').boundingBox();
      expect(controls.x).toBeGreaterThanOrEqual(id.x + id.width);
    }
  });

  test('switching a GPT heads-up model updates the saved Lead models notice without a reload', async ({ page }) => {
    await fs.writeFile(own.cache, JSON.stringify({ models: [{ slug: 'gpt-9-sol', visibility: 'list' }] }));
    await fs.writeFile(own.models, 'gpt.heavy = gpt-6.1-sol @high\ngpt.lead = gpt-6.1-sol @low\n');
    await seed(page);
    await open(page);
    const notice = page.locator('.m-legacy li[data-provider="gpt"][data-role="lead"]');
    await expect(notice).toContainText('Heavy is gpt-6.1-sol (high)');
    await tab(page, 'GPT');
    await page.locator('.model-row[data-tier="heavy"] .hu').getByRole('button', { name: 'Switch' }).click();
    await expect(notice).toContainText('Heavy is gpt-9-sol (high)');
  });

  test('the shared ladders save at once and the role rows follow', async ({ page }) => {
    await seed(page);
    await open(page);
    const lead = page.locator('[data-order="lead_order"]'), worker = page.locator('[data-order="worker_order"]');
    await expect(worker.getByRole('checkbox')).toHaveCount(0);
    await disclosure(page, 'reviewer').locator('summary').click();
    const request = page.waitForRequest((r) => r.url().endsWith('/api/settings/balancing') && r.method() === 'PUT');
    await worker.getByRole('button', { name: 'Move GPT down' }).click();
    expect((await request).postDataJSON()).toEqual({ worker_order: ['claude', 'gpt', 'gemini'] });
    await expect(disclosure(page, 'reviewer').locator('.order-resolved')).toHaveText('Uses Worker ladder: Claude → GPT → Antigravity (Gemini)');
    await expect(preview(page, 'reviewer')).toHaveText(/^Claude: /);
    await expect(page.locator('.note[data-for="section"]')).toHaveText('Saved, applies to new sessions');
    await lead.getByRole('checkbox').uncheck();
    await lead.getByRole('button', { name: '+ Antigravity (Gemini)' }).click();
    await lead.getByRole('button', { name: 'Leave Claude out' }).click();
    await expect.poll(async () => (await settings(page)).lead_order).toEqual(['gpt', 'gemini']);
    expect((await settings(page)).worker_order).toEqual(['claude', 'gpt', 'gemini']);
    await page.route('**/api/settings/balancing', (r) => r.fulfill({ status: 409, json: { error: 'no ladder left' } }));
    await worker.getByRole('button', { name: 'Move Claude down' }).click();
    await expect(page.locator('[data-row="ladder:worker_order"]').getByRole('alert')).toHaveText('no ladder left');
    await expect(items(worker)).toHaveText(['Claude', 'GPT', 'Antigravity (Gemini)']);
  });

  test('tabs list only enabled providers, and a Not used tier disables its pills', async ({ page }) => {
    await fs.writeFile(own.cache, JSON.stringify({ models: [{ slug: 'gpt-9-sol', visibility: 'list' }] }));
    await seed(page);
    await open(page);
    await expect(page.getByRole('tab')).toHaveText(['Claude', 'GPT', 'Antigravity (Gemini)', 'Antigravity (third party)']);
    await expect(page.getByRole('tab', { name: 'Claude' })).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#tier-panel .hu')).toHaveCount(0);
    await tab(page, 'GPT');
    await expect(page.locator('.model-row[data-tier="heavy"] .hu')).toContainText('Newer model · gpt-9-sol is available for Heavy.');
    await page.getByLabel('GPT light model', { exact: true }).selectOption('__none');
    await expect(pills(page, 'GPT light').getByRole('radio').first()).toBeDisabled();
    await expect(page.getByRole('tab', { name: 'GPT' })).toHaveAttribute('aria-selected', 'true');
    await page.locator('.model-row[data-tier="heavy"] .hu').getByRole('button', { name: 'Switch' }).click();
    await expect(page.getByLabel('GPT heavy model', { exact: true })).toHaveValue('gpt-9-sol');
    await expect(preview(page, 'lead')).toContainText('GPT: gpt-9-sol');
  });

  test('the saved Lead models notice recovers a Not used tier only on a press, and Dismiss ends it', async ({ page }) => {
    await fs.writeFile(own.models, 'claude.heavy = none\nclaude.lead = claude-sonnet-5-5 @medium\ngpt.heavy = gpt-6.1-sol @high\ngpt.lead = gpt-6.1-sol @low\n');
    await seed(page);
    await open(page);
    const notice = page.locator('.m-legacy');
    await expect(notice).toContainText('Claude lead was claude-sonnet-5-5 (medium); Heavy is Not used');
    await expect(notice).toContainText('GPT lead was gpt-6.1-sol (low); Heavy is gpt-6.1-sol (high)');
    // Only the Not used cell offers a recovery, and nothing is written until it is pressed.
    await expect(notice.getByRole('button', { name: /^Use / })).toHaveText(['Use claude-sonnet-5-5 for Heavy']);
    expect((await settings(page)).models.claude.heavy).toBeNull();
    await notice.getByRole('button', { name: 'Use claude-sonnet-5-5 for Heavy' }).click();
    await expect.poll(async () => (await settings(page)).models.claude.heavy).toEqual({ model: 'claude-sonnet-5-5', effort: 'medium' });
    await expect(notice).not.toContainText('Claude lead was');
    await expect(page.getByLabel('Claude heavy model', { exact: true })).toHaveValue('claude-sonnet-5-5');
    await expect(preview(page, 'lead')).toContainText('Claude: claude-sonnet-5-5 (medium)');
    expect((await settings(page)).models.gpt.heavy.effort).toBe('high');
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(notice).toBeVisible();
    await noSideScroll(page);
    await notice.getByRole('button', { name: 'Dismiss' }).click();
    await expect(notice).toHaveCount(0);
    await open(page);
    await expect(notice).toHaveCount(0);
    expect((await settings(page)).lead_tier_notice_dismissed).toBe(true);
  });

  test('with every provider on, a phone shows the open ladder without sideways scrolling', { tag: '@firefox' }, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width: 390, height: 844 });
    await openPage(page, own, '/app/settings#models');
    await expect(page.getByRole('tab')).toHaveCount(6, { timeout: 15000 });
    await disclosure(page, 'lead').locator('summary').click();
    await mode(page, 'lead', 'Custom').click();
    await expect(disclosure(page, 'lead').getByRole('checkbox')).toBeVisible();
    await noSideScroll(page);
    const columns = page.locator('.ladder');
    expect((await columns.nth(1).boundingBox()).y).toBeGreaterThan((await columns.nth(0).boundingBox()).y + 40);
    for (const name of ['Claude', 'Antigravity (Gemini)', 'Antigravity (third party)']) {
      await tab(page, name);
      await noSideScroll(page);
    }
  });
});

// A change made elsewhere reaches an open Settings page. Writes here go straight to the hub
// from the test, so the page learns of them only through its own polling.
test.describe('live refresh', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  let heldReadSeq = 0;
  const activeUnblockers = [];
  test.afterEach(async ({ page }) => {
    for (const unblock of activeUnblockers.splice(0)) await unblock().catch(() => {});
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });
  let own;
  test.beforeEach(async () => {
    const state = await makeDir('app-settings-live-');
    const models = path.join(state, 'models');
    const modelsCache = path.join(state, 'models-cache.json');
    await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
    const server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
    own = { state, server };
  });
  test.afterEach(async () => { await own.server.stop(); });

  const open = async (page, hash) => {
    await openPage(page, own, '/app/settings#' + hash);
    await expect(page.locator(`.catview[data-category="${hash}"]`)).toBeVisible({ timeout: 15000 });
  };
  const send = (page, route, body, method = 'PUT') => page.evaluate(async ([route, body, method]) => {
    const response = await fetch('/wheelchair/api' + route, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
    return response.json();
  }, [route, body, method]);
  const prefs = (page, body) => send(page, '/settings/preferences', body);
  // The poller also ticks when the tab becomes visible, which saves waiting out the interval.
  const tick = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const isSettingsRead = (request) => request.method() === 'GET' && new URL(request.url()).pathname === '/wheelchair/api/settings';
  // Poll once and wait until the page has taken the new snapshot in.
  const refreshed = async (page) => {
    const answered = page.waitForResponse((r) => isSettingsRead(r.request()), { timeout: 15000 });
    await tick(page);
    await (await answered).finished();
    await page.waitForTimeout(200);
  };
  const block = (page, name) => page.locator(`.block[data-block="${name}"]`);
  const banner = (page, name) => block(page, name).locator('.stale-banner');
  const loadLatest = (page, name) => banner(page, name).getByRole('button', { name: 'Load latest' }).click();
  const userName = (page) => page.getByLabel('Your name', { exact: true });
  const style = async (page, patch) => {
    const { style: current } = await settings(page);
    await send(page, '/settings/style', { ...current, ...patch });
  };
  const template = (page, name, extra = {}) => send(page, '/settings/templates', { name, role: 'worker', scope: 'all', switches: {}, text: '', ...extra }, 'POST');

  // Holds the next GET /settings after the hub has answered it, so it arrives out of date.
  const holdNextRead = async (page) => {
    const token = String(++heldReadSeq);
    await page.evaluate(() => {
      window.__wcHeldSettled = window.__wcHeldSettled || {};
      if (!window.__wcFetchWrapped) {
        window.__wcFetchWrapped = true;
        const origFetch = window.fetch;
        window.fetch = async (...args) => {
          const res = await origFetch(...args);
          const id = res.headers.get('x-wc-held-read');
          if (id) {
            const origJson = res.json.bind(res);
            res.json = (...jsonArgs) => origJson(...jsonArgs).finally(() => {
              setTimeout(() => { window.__wcHeldSettled[id] = true; }, 0);
            });
          }
          return res;
        };
      }
    });
    let releaseGate, unblockGate;
    const gate = new Promise((resolve) => { releaseGate = resolve; });
    const followup = new Promise((resolve) => { unblockGate = resolve; });
    const inFlight = [];
    let taken = false, seen = false, delivered = false, unblocked = false, followupCount = 0;
    const handler = (route) => {
      const req = route.request();
      if (!isSettingsRead(req) || req.headers()['x-wc-test-probe'] === '1') return route.fallback();
      if (taken) {
        followupCount++;
        const pending = (async () => {
          try {
            if (!unblocked) await followup;
            const res = await route.fetch();
            await route.fulfill({ response: res });
          } catch (_) { /* Page may close during failure teardown. */ }
        })();
        inFlight.push(pending);
        return pending;
      }
      taken = true;
      const pending = (async () => {
        try {
          const response = await route.fetch();
          seen = true;
          await gate;
          await route.fulfill({ response, headers: { ...response.headers(), 'x-wc-held-read': token } });
          delivered = true;
        } catch (_) { /* Page may close during failure teardown. */ }
      })();
      inFlight.push(pending);
      return pending;
    };
    await page.route('**/api/settings', handler);
    const unblock = async ({ expectFollowup = false } = {}) => {
      if (unblocked) return;
      if (expectFollowup) await expect.poll(() => followupCount, { timeout: 15000 }).toBeGreaterThanOrEqual(1);
      unblocked = true;
      releaseGate();
      unblockGate();
      await Promise.allSettled(inFlight);
      await page.unroute('**/api/settings', handler);
    };
    activeUnblockers.push(() => unblock());
    return {
      held: () => expect.poll(() => seen, { timeout: 15000 }).toBe(true),
      release: async () => {
        releaseGate();
        await expect.poll(() => delivered, { timeout: 15000 }).toBe(true);
        await expect.poll(() => page.evaluate((tok) => Boolean(window.__wcHeldSettled?.[tok]), token), { timeout: 15000 }).toBe(true);
      },
      unblock,
    };
  };

  test('an outside change repaints a clean block within one poll, without a reload', async ({ page }) => {
    await open(page, 'you');
    await expect(userName(page)).toHaveValue('');
    await page.evaluate(() => { window.sameDocument = true; });
    await prefs(page, { user_name: 'Robin' });
    await expect(userName(page)).toHaveValue('Robin', { timeout: 12000 });
    await style(page, { terms: 'avoid', text: 'Outside words' });
    await expect(page.locator('#style-text')).toHaveValue('Outside words', { timeout: 12000 });
    await expect(page.getByLabel('Technical terms')).toHaveValue('avoid');
    expect(await page.evaluate(() => window.sameDocument)).toBe(true);
    await expect(page.locator('.stale-banner')).toHaveCount(0);
  });

  test('balancing, models, threads and the open template follow outside changes', async ({ page }) => {
    await open(page, 'usage');
    await template(page, 'First template');
    await expect(page.locator('#bal-leave')).toHaveValue('10');
    await send(page, '/settings/balancing', { leave: 33 });
    await refreshed(page);
    await expect(page.locator('#bal-leave')).toHaveValue('33');

    await page.locator('#sections a[data-section="models"]').click();
    await expect(tier(page, 'Checker', 'Heavy')).toHaveAttribute('aria-checked', 'true');
    const ladder = page.locator('[data-order="lead_order"] li');
    const before = await ladder.evaluateAll((items) => items.map((i) => i.dataset.provider));
    const workerLadder = page.locator('[data-order="worker_order"] li');
    const workersBefore = await workerLadder.evaluateAll((items) => items.map((i) => i.dataset.provider));
    const { lead_order: order, worker_order: workers } = await settings(page);
    await send(page, '/settings/balancing', { lead_order: [...order].filter((p) => p !== 'any').reverse().concat('any'), worker_order: [...workers].reverse() });
    await prefs(page, { other_agents: { verifier: 'light' }, review_families: 'claude' });
    await refreshed(page);
    await expect(tier(page, 'Checker', 'Light')).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByRole('radiogroup', { name: 'Reviewers and checkers' }).getByRole('radio', { name: 'Claude', exact: true })).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => ladder.evaluateAll((items) => items.map((i) => i.dataset.provider))).toEqual([...before].reverse());
    await expect.poll(() => workerLadder.evaluateAll((items) => items.map((i) => i.dataset.provider))).toEqual([...workersBefore].reverse());

    await page.locator('#sections a[data-section="threads"]').click();
    await expect(page.getByRole('radiogroup', { name: 'Tool steps' }).getByRole('radio', { name: 'Hide' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByLabel('Command card expiry', { exact: true })).toHaveValue('60');
    await prefs(page, { tool_steps: 'show', command_expiry_minutes: 30 });
    await refreshed(page);
    await expect(page.getByRole('radiogroup', { name: 'Tool steps' }).getByRole('radio', { name: 'Show' })).toHaveAttribute('aria-checked', 'true');
    await expect(page.getByLabel('Command card expiry', { exact: true })).toHaveValue('30');

    await page.locator('#sections a[data-section="behavior"]').click();
    await expect(page.locator('#tname')).toHaveValue('First template');
    const [first] = (await settings(page)).templates;
    await send(page, '/settings/templates/' + first.id, { name: 'Renamed elsewhere', role: 'worker', scope: 'all', switches: {}, text: 'new words' });
    await refreshed(page);
    await expect(page.locator('#tname')).toHaveValue('Renamed elsewhere');
    await expect(page.locator('#textra')).toHaveValue('new words');
    await expect(page.locator('.stale-banner')).toHaveCount(0);
  });

  test('a focused field holds the repaint until focus leaves', async ({ page }) => {
    await open(page, 'you');
    await userName(page).focus();
    await prefs(page, { user_name: 'Robin' });
    await refreshed(page);
    await expect(userName(page)).toHaveValue('');
    await expect(userName(page)).toBeFocused();
    await expect(banner(page, 'name')).toHaveCount(0);
    await userName(page).blur();
    await expect(userName(page)).toHaveValue('Robin');

    const terms = page.getByLabel('Technical terms');
    await terms.focus();
    await style(page, { terms: 'freely' });
    await refreshed(page);
    await expect(terms).toHaveValue('build-up');
    await expect(terms).toBeFocused();
    await terms.blur();
    await expect(terms).toHaveValue('freely');
  });

  test('typing into a field that held an outside change back shows the banner', async ({ page }) => {
    await open(page, 'you');
    await userName(page).focus();
    await prefs(page, { user_name: 'Robin' });
    await refreshed(page);
    await userName(page).pressSequentially('Mine');
    await expect(banner(page, 'name')).toContainText('Updated elsewhere.');
    await expect(userName(page)).toHaveValue('Mine');
    await userName(page).blur();
    await expect(userName(page)).toHaveValue('Mine');
    await loadLatest(page, 'name');
    await expect(userName(page)).toHaveValue('Robin');
    await expect(banner(page, 'name')).toHaveCount(0);
  });

  test('a focused checkbox, button or summary does not hold the repaint and keeps focus', async ({ page }) => {
    await open(page, 'models');
    const ladder = () => page.locator('[data-order="lead_order"] li').evaluateAll((items) => items.map((i) => i.dataset.provider));
    const reverse = async () => {
      const order = (await settings(page)).lead_order.filter((p) => p !== 'any');
      await send(page, '/settings/balancing', { lead_order: [...order].reverse().concat('any') });
    };
    const any = page.locator('[data-focus="lead_order:any"]');
    await any.focus();
    const first = await ladder();
    await reverse();
    await refreshed(page);
    expect(await ladder()).toEqual([...first].reverse());
    await expect(any).toBeFocused();

    const radio = tier(page, 'Checker', 'Heavy');
    await radio.focus();
    await prefs(page, { other_agents: { verifier: 'light' } });
    await refreshed(page);
    await expect(tier(page, 'Checker', 'Light')).toHaveAttribute('aria-checked', 'true');
    await expect(tier(page, 'Checker', 'Heavy')).toBeFocused();

    const summary = page.locator('[data-focus="summary:verifier"]');
    await summary.focus();
    await prefs(page, { other_agents: { verifier: 'standard' } });
    await refreshed(page);
    await expect(tier(page, 'Checker', 'Standard')).toHaveAttribute('aria-checked', 'true');
    await expect(summary).toBeFocused();
    await expect(page.locator('.stale-banner')).toHaveCount(0);
  });

  test('typed name: the banner keeps it, Save still saves it', async ({ page }) => {
    await open(page, 'you');
    await userName(page).fill('Mine');
    await prefs(page, { user_name: 'Robin' });
    await refreshed(page);
    await expect(banner(page, 'name')).toContainText('Updated elsewhere.');
    await expect(userName(page)).toHaveValue('Mine');
    await block(page, 'name').getByRole('button', { name: 'Save' }).click();
    await expect(banner(page, 'name')).toHaveCount(0);
    await expect.poll(async () => (await settings(page)).user_name).toBe('Mine');
    await expect(userName(page)).toHaveValue('Mine');
  });

  test('a draft typed back to what it started from takes the newer value', async ({ page }) => {
    await open(page, 'you');
    await userName(page).fill('Mine');
    await prefs(page, { user_name: 'Robin' });
    await refreshed(page);
    await expect(banner(page, 'name')).toHaveCount(1);
    await userName(page).fill('');
    await userName(page).blur();
    await expect(userName(page)).toHaveValue('Robin');
    await expect(banner(page, 'name')).toHaveCount(0);
  });

  test('writing style keeps a phrase typed but not added until Load latest', async ({ page }) => {
    await open(page, 'you');
    const phrase = page.getByLabel('Add a phrase');
    const ownWords = await page.locator('#style-text').inputValue();
    await phrase.fill('synergy');
    await phrase.blur();
    await style(page, { text: 'Outside words' });
    await refreshed(page);
    await expect(banner(page, 'writing')).toContainText('Updated elsewhere.');
    await expect(phrase).toHaveValue('synergy');
    await expect(page.locator('#style-text')).toHaveValue(ownWords);
    await loadLatest(page, 'writing');
    await expect(page.locator('#style-text')).toHaveValue('Outside words');
    await expect(page.getByLabel('Add a phrase')).toHaveValue('');
    await expect(banner(page, 'writing')).toHaveCount(0);
  });

  test('a balancing draft keeps its values until Load latest, and survives leaving the category', async ({ page }) => {
    await open(page, 'usage');
    await page.locator('#bal-margin').fill('42');
    await page.locator('#sections a[data-section="models"]').click();
    await send(page, '/settings/balancing', { leave: 33 });
    await page.locator('#sections a[data-section="usage"]').click();
    await refreshed(page).catch(() => {}); // the revision may already be taken in
    await expect(banner(page, 'balancing')).toContainText('Updated elsewhere.');
    await expect(page.locator('#bal-margin')).toHaveValue('42');
    await loadLatest(page, 'balancing');
    await expect(page.locator('#bal-leave')).toHaveValue('33');
    await expect(page.locator('#bal-margin')).toHaveValue('5');
    await expect(banner(page, 'balancing')).toHaveCount(0);
  });

  test('an edited template keeps its words until Load latest; saving it raises no banner', async ({ page }) => {
    await open(page, 'you');
    const made = await template(page, 'Mine');
    await open(page, 'behavior');
    await page.reload();
    await page.locator('#textra').fill('my own words');
    await send(page, '/settings/templates/' + made.id, { name: 'Theirs', role: 'worker', scope: 'all', switches: {}, text: 'their words' });
    await refreshed(page);
    await expect(banner(page, 'templates')).toContainText('Updated elsewhere.');
    await expect(page.locator('#textra')).toHaveValue('my own words');
    await loadLatest(page, 'templates');
    await expect(page.locator('#textra')).toHaveValue('their words');
    await expect(page.locator('#tname')).toHaveValue('Theirs');
    await expect(banner(page, 'templates')).toHaveCount(0);

    await page.locator('#textra').fill('saved words');
    await page.locator('#save-template').click();
    await expect(page.locator('.tpl-edit .note')).toContainText('Saved.');
    await page.locator('#toggle-use').click();
    await expect(page.locator('#toggle-use')).toHaveText('Stop using');
    await prefs(page, { user_name: 'unrelated' });
    await refreshed(page);
    await expect(page.locator('.stale-banner')).toHaveCount(0);
    await expect(page.locator('#textra')).toHaveValue('saved words');
  });

  test('a new custom model being typed is kept when the tiers change elsewhere', async ({ page }) => {
    await open(page, 'models');
    await page.getByLabel('Claude standard model', { exact: true }).selectOption('__other');
    await page.getByLabel('Claude standard model, other').fill('my-model');
    await send(page, '/settings/models', { provider: 'claude', slot: 'heavy', model: null });
    await refreshed(page);
    await expect(banner(page, 'tiers')).toContainText('Updated elsewhere.');
    await expect(page.getByLabel('Claude standard model, other')).toHaveValue('my-model');
    await loadLatest(page, 'tiers');
    await expect(page.getByLabel('Claude heavy model', { exact: true })).toHaveValue('__none');
    await expect(page.getByLabel('Claude standard model, other')).toHaveCount(0);
  });

  test('a refresh read that lands after a save never undoes it', async ({ page }) => {
    test.slow();
    await open(page, 'you');
    const read = await holdNextRead(page);
    await prefs(page, { tool_steps: 'show' });
    await tick(page);
    await read.held();
    await userName(page).fill('Mine');
    await block(page, 'name').getByRole('button', { name: 'Save' }).click();
    await expect(block(page, 'name').locator('.note')).toHaveText('Saved');
    await userName(page).blur();
    await read.release();
    // Read once, not retried here and below: the next poll would repair a rollback and hide it.
    expect(await userName(page).inputValue()).toBe('Mine');
    await expect(banner(page, 'name')).toHaveCount(0);
    await read.unblock();
  });

  test('a late reserved-provider read never undoes a balancing save', async ({ page }) => {
    test.slow();
    await open(page, 'models');
    const read = await holdNextRead(page);
    await page.locator('#sections a[data-section="usage"]').click();
    await read.held();
    await page.locator('#bal-leave').fill('44');
    await page.locator('#bal-save').click();
    await expect(block(page, 'balancing').locator('.note')).toHaveText('Saved, applies to new sessions');
    await page.locator('#bal-save').blur();
    await read.release();
    expect(await page.locator('#bal-leave').inputValue()).toBe('44');
    await expect(banner(page, 'balancing')).toHaveCount(0);
    await read.unblock();
  });

  test('a late model re-read never undoes a newer save', async ({ page }) => {
    test.slow();
    await open(page, 'models');
    const read = await holdNextRead(page);
    await page.getByLabel('Claude standard model', { exact: true }).selectOption('__none');
    await read.held();
    await tier(page, 'Checker', 'Light').click();
    await expect(page.locator('.cat-head .note')).toHaveText('Saved, applies to new sessions');
    await expect.poll(async () => (await settings(page)).other_agents.verifier, { timeout: 15000 }).toBe('light');
    await read.release();
    expect(await tier(page, 'Checker', 'Light').getAttribute('aria-checked')).toBe('true');
    expect(await page.getByLabel('Claude standard model', { exact: true }).inputValue()).toBe('__none');
    await expect(page.locator('.stale-banner')).toHaveCount(0);
    await read.unblock({ expectFollowup: true });
  });

  test('a late harness status never rolls back newer switches', async ({ page }) => {
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    let asked = 0;
    const names = ['claude', 'gpt', 'gemini', 'kimi', 'openrouter'];
    const rows = Object.fromEntries(names.map((n) => [n, { installed: true, version: '1', signed_in: true, recipe: true }]));
    await page.route('**/api/harnesses**', async (route) => {
      asked += 1;
      await gate;
      await route.fulfill({ json: { switches: Object.fromEntries(names.map((n) => [n, n !== 'kimi'])), threads_using: {}, machines: [{ name: 'hub', reachable: true, harnesses: rows }], can_start: { machine: 'hub', lead: { ok: true }, worker: { ok: true } } } });
    });
    await page.route('**/api/machines/*/harnesses/*/install', (r) => r.fulfill({ json: { state: 'idle' } }));
    await open(page, 'providers');
    await expect.poll(() => asked).toBeGreaterThan(0);
    await prefs(page, { user_name: 'newer snapshot' }); // moves the revision, not the switches
    await refreshed(page);
    release();
    // The rows are drawn from the held answer, so it has been taken in by now.
    await expect(page.locator('.h-row[data-provider="kimi"]')).toBeVisible();
    await expect(page.getByRole('switch', { name: /Use Kimi/ })).toBeChecked();
  });

  test('an idle page reads only the revision', async ({ page }) => {
    const seen = { settings: 0, revision: 0 };
    page.on('request', (request) => {
      if (isSettingsRead(request)) seen.settings += 1;
      if (new URL(request.url()).pathname === '/wheelchair/api/settings/revision') seen.revision += 1;
    });
    await open(page, 'you');
    await expect(userName(page)).toBeVisible();
    for (let i = 0; i < 3; i += 1) {
      const before = seen.revision;
      await tick(page);
      await expect.poll(() => seen.revision).toBeGreaterThan(before);
      await page.waitForTimeout(100);
    }
    expect(seen.settings).toBe(1);
  });

  // Shared keys are stubbed, as no machine service runs here; so is the key store's revision.
  const sharedStubs = async (page, state) => {
    await page.route('**/api/new-thread*', (r) => r.fulfill({ json: { machine: 'hub', machines: ['hub'] } }));
    await page.route('**/api/shared-keys/read', (r) => { state.reads += 1; return r.fulfill({ json: { revision: state.revision, keys: state.keys, notes: [] } }); });
    await page.route('**/api/settings/revision', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ json: { ...await response.json(), shared_keys: 'stub:' + state.revision } });
    });
    await page.route('**/api/project-tools/read', (r) => r.fulfill({ json: { repo: 'owner/' + r.request().postDataJSON().path.split('/').pop() } }));
  };
  const key = (name) => ({ name, stored: true, tools: [] });

  test('shared keys follow the machine, keep focus, and keep typed values until Load latest', async ({ page }) => {
    const state = { revision: 1, reads: 0, keys: [key('ONE')] };
    await sharedStubs(page, state);
    await open(page, 'shared-tools');
    await expect(page.locator('[data-key="ONE"]')).toBeVisible();
    const replace = page.locator('[data-focus="shared-key:ONE:set"]');
    await replace.focus();
    state.keys = [key('ONE'), key('TWO')];
    state.revision = 2;
    await tick(page);
    await expect(page.locator('[data-key="TWO"]')).toBeVisible();
    await expect(replace).toBeFocused();

    const value = page.getByLabel('Value for ONE');
    await value.fill('typed-secret');
    await value.blur();
    state.keys = [key('ONE'), key('THREE')];
    state.revision = 3;
    await tick(page);
    await expect(banner(page, 'shared-tools')).toContainText('Updated elsewhere.');
    await expect(value).toHaveValue('typed-secret');
    await expect(page.locator('[data-key="THREE"]')).toHaveCount(0);
    await loadLatest(page, 'shared-tools');
    await expect(page.locator('[data-key="THREE"]')).toBeVisible();
    await expect(page.getByLabel('Value for ONE')).toHaveValue('');
    await expect(banner(page, 'shared-tools')).toHaveCount(0);
  });

  test('the shared tools project and saved folders follow outside changes, even made while away', async ({ page }) => {
    const state = { revision: 1, reads: 0, keys: [] };
    await sharedStubs(page, state);
    let dirs = [{ name: 'alpha', path: '/p/alpha', machine: 'hub' }];
    await page.route('**/api/settings', async (route) => {
      if (!isSettingsRead(route.request())) return route.fallback();
      const response = await route.fetch();
      await route.fulfill({ json: { ...await response.json(), saved_dirs: dirs } });
    });
    await open(page, 'shared-tools');
    const project = page.getByLabel('Shared tools project');
    await expect(project.locator('option')).toHaveText(['None', 'alpha']);
    await prefs(page, { shared_tools_repo: 'owner/alpha' });
    await refreshed(page);
    await expect(project).toHaveValue('owner/alpha');

    await page.locator('#sections a[data-section="you"]').click();
    dirs = [...dirs, { name: 'beta', path: '/p/beta', machine: 'hub' }];
    await prefs(page, { user_name: 'bump' });
    await refreshed(page);
    await page.locator('#sections a[data-section="shared-tools"]').click();
    await expect(project.locator('option')).toHaveText(['None', 'alpha', 'beta']);
  });

  for (const control of ['delete', 'duplicate', 'toggle-use', 'see-full', 'save-template']) {
    test(`deleting the open template elsewhere never moves focus to the next one’s #${control}`, async ({ page }) => {
      await open(page, 'behavior');
      const alpha = await template(page, 'Alpha');
      await template(page, 'Bravo');
      await refreshed(page);
      await page.locator('.tpl-item', { hasText: 'Alpha' }).click();
      await expect(page.locator('#tname')).toHaveValue('Alpha');
      await page.locator('#' + control).focus();
      await expect(page.locator('#' + control)).toBeFocused();
      await send(page, '/settings/templates/' + alpha.id, undefined, 'DELETE');
      await refreshed(page);
      await expect(page.locator('#tname')).toHaveValue('Bravo');
      await expect(page.locator('#' + control)).not.toBeFocused();
    });
  }

  test('a late legacy notice re-read never undoes a newer save', async ({ page }) => {
    test.slow();
    // The notice showing makes a tier save read /settings again (refreshDiffs).
    await fs.writeFile(path.join(own.state, 'models'), 'claude.heavy = none\nclaude.lead = claude-sonnet-5-5 @medium\n');
    await open(page, 'models');
    await expect(page.locator('.m-legacy')).toBeVisible({ timeout: 15000 });
    const read = await holdNextRead(page);
    await tier(page, 'Checker', 'Light').click();
    await read.held();
    const model = page.getByRole('radiogroup', { name: 'What steps up first' }).getByRole('radio', { name: 'Model' });
    await model.click();
    await expect.poll(async () => (await settings(page)).escalation.first, { timeout: 15000 }).toBe('model');
    await expect(model).toHaveAttribute('aria-checked', 'true');
    await model.blur();
    await read.release();
    expect(await model.getAttribute('aria-checked')).toBe('true');
    await read.unblock();
  });

  for (const [title, status] of [['saving a shared key', 200], ['a refused shared key save', 409]]) {
    test(`${title} catches the project picker up with an outside change`, async ({ page }) => {
      const state = { revision: 1, reads: 0, keys: [key('ONE')] };
      await sharedStubs(page, state);
      await page.route('**/api/shared-keys/save', (r) => {
        state.revision += 1;
        return r.fulfill(status === 200 ? { json: { outcome: 'saved', revision: state.revision, keys: [] } }
          : { status, json: { outcome: 'refused', reason: 'changed elsewhere, reload' } });
      });
      await open(page, 'shared-tools');
      const project = page.getByLabel('Shared tools project');
      await expect(project).toBeEnabled();
      await expect(project).toHaveValue('');
      await page.getByLabel('Value for ONE').fill('typed-secret');
      await prefs(page, { shared_tools_repo: 'owner/elsewhere' });
      await refreshed(page);
      await expect(banner(page, 'shared-tools')).toContainText('Updated elsewhere.');
      await expect(project).toHaveValue('');
      await page.locator('[data-focus="shared-key:ONE:set"]').click();
      await expect(project).toHaveValue('owner/elsewhere');
      await expect(banner(page, 'shared-tools')).toHaveCount(0);
      const refusal = page.getByRole('alert').filter({ hasText: 'changed elsewhere, reload' });
      if (status === 409) await expect(refusal).toBeVisible();
      else await expect(refusal).toHaveCount(0);
    });
  }
});

test('old Project tools links show a dismissible migration notice', async ({ page }) => {
  for (const initial of [true, false]) {
    await openPage(page, context, initial ? '/app/settings#tools' : '/app/settings');
    if (!initial) await page.evaluate(() => { location.hash = 'tools'; });
    await expect(page).toHaveURL(/\/app\/projects$/);
    const notice = page.locator('#moved-notice');
    await expect(notice).toContainText('Project tools moved here');
    await notice.getByRole('button', { name: 'Dismiss' }).click();
    await expect(notice).toBeHidden();
  }
});

test.describe('session compaction', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  let own;
  test.beforeEach(async () => {
    const state = await makeDir('app-settings-compaction-');
    const models = path.join(state, 'models');
    const modelsCache = path.join(state, 'models-cache.json');
    await fs.writeFile(modelsCache, JSON.stringify({ models: [] }));
    const server = await startServer({ stateDir: state, env: { WHEELCHAIR_AGY: '', WHEELCHAIR_MODELS: models, WHEELCHAIR_MODELS_CACHE: modelsCache } });
    own = { state, server };
  });
  test.afterEach(async ({ page }) => {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await own.server.stop();
  });

  const block = (page) => page.locator('.block[data-block="compaction"]');
  const banner = (page) => block(page).locator('.stale-banner');
  const field = (page, tool) => page.getByLabel(`${tool.label} compaction limit`, { exact: true });
  const save = (page) => block(page).getByRole('button', { name: 'Save', exact: true }).click();
  const status = (page) => block(page).getByRole('status').filter({ hasText: 'Saved' });
  const limits = async (page) => (await settings(page)).compaction_limits;
  const prefs = (page, compaction_limits) => page.evaluate(async (body) => {
    const response = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body });
    if (!response.ok) throw new Error(await response.text());
  }, JSON.stringify({ compaction_limits }));
  const refreshed = async (page) => {
    const answered = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/wheelchair/api/settings', { timeout: 15000 });
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await (await answered).finished();
    await page.waitForTimeout(200);
  };
  const open = async (page) => {
    await openPage(page, own, '/app/settings#usage');
    await expect(block(page).getByRole('heading', { name: 'Session compaction' })).toBeVisible({ timeout: 15000 });
    return page.evaluate(() => window.WHEELCHAIR_TOOLS.filter((t) => t.settings.compaction).map((t) => ({ provider: t.provider, label: t.label, ...t.settings.compaction })));
  };
  const sent = (page) => {
    const bodies = [];
    page.on('request', (r) => { if (r.method() === 'PUT' && r.url().endsWith('/api/settings/preferences') && r.postDataJSON().compaction_limits) bodies.push(r.postDataJSON()); });
    return bodies;
  };

  test('shows a row per tool with its words and formatted limit', async ({ page }) => {
    const tools = await open(page);
    expect(tools.length).toBeGreaterThanOrEqual(3);
    await expect(block(page).locator('[data-compaction]')).toHaveCount(tools.length);
    await expect(block(page)).toContainText('next idle turn');
    await expect(block(page)).toContainText('newly started sessions');
    for (const tool of tools) {
      const row = block(page).locator(`[data-compaction="${tool.provider}"]`);
      await expect(row).toContainText(tool.label);
      await expect(row).toContainText(tool.note);
      await expect(row).toContainText(tool.placeholder);
      await expect(field(page, tool)).toHaveAttribute('placeholder', tool.placeholder);
      await expect(field(page, tool)).toHaveValue(tool.defaultLimit === null ? '' : `${tool.defaultLimit / 1000}k`);
    }
    await prefs(page, { [tools[0].provider]: 1000000, [tools[1].provider]: 123456 });
    await page.reload();
    await expect(field(page, tools[0])).toHaveValue('1m');
    await expect(field(page, tools[1])).toHaveValue('123456');
  });

  test('reads shorthand and blank, saves only what changed, and refuses what it cannot read', async ({ page }) => {
    const [a, b, c] = await open(page);
    await prefs(page, { [a.provider]: 200000, [b.provider]: 300000, [c.provider]: 400000 });
    await page.reload();
    await expect(field(page, a)).toHaveValue('200k');
    const bodies = sent(page);

    await field(page, a).fill('160K');
    await save(page);
    await expect(status(page)).toBeVisible();
    expect(bodies.at(-1)).toEqual({ compaction_limits: { [a.provider]: 160000 } });

    await field(page, b).fill('1M');
    await field(page, c).fill('   ');
    await save(page);
    await expect.poll(() => bodies.length).toBe(2);
    expect(bodies.at(-1)).toEqual({ compaction_limits: { [b.provider]: 1000000, [c.provider]: null } });
    await expect(field(page, b)).toHaveValue('1m');
    await expect.poll(() => limits(page)).toMatchObject({ [a.provider]: 160000, [b.provider]: 1000000, [c.provider]: null });

    for (const bad of ['lots', '1.5m', '99999', '2m']) {
      await field(page, a).fill(bad);
      await field(page, b).fill('500k');
      await save(page);
      await expect(block(page).locator(`[data-compaction="${a.provider}"] .inline-err`)).toContainText('Enter 100k to 1m');
      await expect(field(page, a)).toHaveValue(bad);
    }
    expect(bodies.length).toBe(2);
    // The same number written another way is no change.
    await field(page, a).fill('160000');
    await field(page, b).fill('1000k');
    await save(page);
    await expect(block(page).locator('.inline-err')).toHaveCount(0);
    expect(bodies.length).toBe(2);
  });

  test('an unsaved limit survives an outside change, and saving it keeps the other tool', async ({ page }) => {
    const [a, b] = await open(page);
    await field(page, a).fill('250k');
    await field(page, a).blur();
    await prefs(page, { [b.provider]: 300000 });
    await refreshed(page);
    await expect(banner(page)).toContainText('Updated elsewhere.');
    await expect(field(page, a)).toHaveValue('250k');

    // Reopening the category after leaving it keeps the draft and the warning.
    await page.evaluate(() => { location.hash = 'models'; });
    await expect(block(page)).toHaveCount(0);
    await page.evaluate(() => { location.hash = 'usage'; });
    await expect(banner(page)).toContainText('Updated elsewhere.');
    await expect(field(page, a)).toHaveValue('250k');

    const bodies = sent(page);
    await save(page);
    await expect(status(page)).toBeVisible();
    expect(bodies).toEqual([{ compaction_limits: { [a.provider]: 250000 } }]);
    await expect(banner(page)).toHaveCount(0);
    await expect(field(page, b)).toHaveValue('300k');
    await expect.poll(() => limits(page)).toMatchObject({ [a.provider]: 250000, [b.provider]: 300000 });
  });

  test('a change made while away is warned about for a draft, and Load latest takes it', async ({ page }) => {
    const [a] = await open(page);
    await field(page, a).fill('250k');
    await page.evaluate(() => { location.hash = 'models'; });
    await expect(block(page)).toHaveCount(0);
    await prefs(page, { [a.provider]: 500000 });
    await refreshed(page);
    await page.evaluate(() => { location.hash = 'usage'; });
    await expect(banner(page)).toContainText('Updated elsewhere.');
    await expect(field(page, a)).toHaveValue('250k');
    await banner(page).getByRole('button', { name: 'Load latest' }).click();
    await expect(field(page, a)).toHaveValue('500k');
    await expect(banner(page)).toHaveCount(0);
  });

  test('a clean block follows outside changes, open or reopened', async ({ page }) => {
    const [a] = await open(page);
    await prefs(page, { [a.provider]: 500000 });
    await refreshed(page);
    await expect(field(page, a)).toHaveValue('500k');
    await page.evaluate(() => { location.hash = 'models'; });
    await expect(block(page)).toHaveCount(0);
    await prefs(page, { [a.provider]: 600000 });
    await refreshed(page);
    await page.evaluate(() => { location.hash = 'usage'; });
    await expect(field(page, a)).toHaveValue('600k');
    await expect(banner(page)).toHaveCount(0);
  });
});

test.describe('Antigravity split models and discovery', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  let srv;
  test.beforeAll(async () => {
    const state = await makeDir('app-settings-agy-split-');
    const server = await startServer({ stateDir: state });
    srv = { state, server };
  });
  test.afterAll(async () => { await srv.server.stop(); });

  test('first-visit remote-only option loads in place without losing saved choice, and dropdowns stay separate', async ({ page }) => {
    let optionCalls = 0;
    const savedCalls = [];
    await page.route('**/api/settings', async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.models.gemini = {
        ...body.models.gemini,
        light: { model: 'gemini-3.8-flash', effort: 'medium' },
      };
      body.models['gemini-third-party'] = {
        light: { model: 'claude-sonnet-4-5', effort: 'high' },
        standard: { model: null, effort: null },
        heavy: { model: null, effort: null },
        critical: { model: null, effort: null },
      };
      body.model_options.gemini = [{ value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash · gemini-3.8-flash', efforts: ['low', 'medium', 'high'] }];
      body.model_options['gemini-third-party'] = [];
      await route.fulfill({ response, json: body });
    });
    await page.route('**/api/settings/model-options', async (route) => {
      optionCalls += 1;
      if (optionCalls === 1) {
        await route.fulfill({
          json: {
            loading: true,
            model_options: {
              gemini: [{ value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash · gemini-3.8-flash', efforts: ['low', 'medium', 'high'] }],
              'gemini-third-party': [],
            },
          },
        });
        return;
      }
      await route.fulfill({
        json: {
          loading: false,
          model_options: {
            gemini: [
              { value: 'gemini-3.8-flash', label: 'Gemini 3.8 Flash · gemini-3.8-flash', efforts: ['low', 'medium', 'high'] },
              { value: 'gemini-remote-only', label: 'Gemini Remote · gemini-remote-only', efforts: ['low', 'high'] },
            ],
            'gemini-third-party': [
              { value: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5 · claude-sonnet-4-5', efforts: ['low', 'medium', 'high'] },
              { value: 'gpt-oss-120b', label: 'GPT OSS 120B · gpt-oss-120b', efforts: [] },
            ],
          },
        },
      });
    });
    await page.route('**/api/settings/models', async (route) => {
      savedCalls.push(route.request().postDataJSON());
      await route.fulfill({ status: 200, json: { models: {} } });
    });

    await openPage(page, srv, '/app/settings#models');
    await tab(page, 'Antigravity (Gemini)');
    const geminiSelect = page.getByLabel('Antigravity (Gemini) light model', { exact: true });
    await expect(geminiSelect).toHaveValue('gemini-3.8-flash');
    await expect(geminiSelect.locator('option[value="gemini-remote-only"]')).toHaveCount(1);
    await expect(geminiSelect).toHaveValue('gemini-3.8-flash');
    expect(savedCalls).toEqual([]);

    await tab(page, 'Antigravity (third party)');
    const tpSelect = page.getByLabel('Antigravity (third party) light model', { exact: true });
    await expect(tpSelect).toHaveValue('claude-sonnet-4-5');
    await expect(tpSelect.locator('option[value="gpt-oss-120b"]')).toHaveCount(1);
    await expect(tpSelect.locator('option[value="gemini-3.8-flash"]')).toHaveCount(0);
    await expect(tpSelect.locator('option[value="gemini-remote-only"]')).toHaveCount(0);
  });
});

test.describe('agent transport per machine', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('shows each machine state and restores the value after a refused save', async ({ page }) => {
    const machines = [
      { name: 'on', reachable: true, agent_transport: 'native', harnesses: {} },
      { name: 'off', reachable: true, agent_transport: 'terminal', harnesses: {} },
      { name: 'offline', reachable: false, harnesses: {} },
      { name: 'old', reachable: true, harnesses: {} },
    ];
    await page.route('**/api/harnesses**', route => route.fulfill({ json: { switches: {}, threads_using: {}, machines, can_start: { machine: 'on', lead: { ok: true }, worker: { ok: true } } } }));
    await page.route('**/api/machines/*/harnesses/*/install', route => route.fulfill({ json: { state: 'idle' } }));
    let refuse = true;
    await page.route('**/api/machines/*/agent-transport', route => {
      if (refuse) return route.fulfill({ status: 409, json: { error: 'Machine refused' } });
      machines.find(machine => machine.name === 'on').agent_transport = route.request().postDataJSON().transport;
      return route.fulfill({ json: { transport: machines[0].agent_transport } });
    });
    await openPage(page, context, '/app/settings#providers');
    const sw = page.getByRole('switch', { name: 'Run agents without terminals' });
    const picker = page.getByLabel('Machine', { exact: true });
    await expect(sw).toBeEnabled(); await expect(sw).toBeChecked();
    await expect(page.getByText('New agents on on run without terminals.', { exact: true })).toBeVisible();
    await sw.focus(); await page.keyboard.press('Space');
    await expect(page.getByRole('alert').filter({ hasText: 'Could not save: Machine refused' })).toBeVisible();
    await expect(sw).toBeChecked(); await expect(sw).toBeEnabled();
    if (process.env.WC_T2_SCREENSHOT) await page.screenshot({ path: process.env.WC_T2_SCREENSHOT });
    refuse = false; await sw.click();
    await expect(sw).not.toBeChecked();
    await expect(page.getByText('New agents on on use terminals. A running thread changes when its lead restarts.', { exact: true })).toBeVisible();
    await picker.selectOption('off');
    await expect(sw).toBeEnabled(); await expect(sw).not.toBeChecked();
    await expect(page.getByText('New agents on off use terminals. A running thread changes when its lead restarts.', { exact: true })).toBeVisible();
    await picker.selectOption('offline');
    await expect(sw).toBeDisabled(); await expect(page.getByText("offline isn't reachable.", { exact: true })).toBeVisible();
    await picker.selectOption('old');
    await expect(sw).toBeDisabled(); await expect(page.getByText('Update Wheelchair on old to change this.', { exact: true })).toBeVisible();
  });
});
