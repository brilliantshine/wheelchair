'use strict';

// Verification levels in the pages (docs/plans/verification-options, Spec 4): the project
// defaults in Settings -> Threads, the New thread selector, the thread header control and the
// done card's status panel. The real hub behind an isolated viewer server, one fake machine.
// With WC_SCREENSHOTS=<dir> set, the last block also writes one PNG per agreed mockup there.
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const { test, expect } = require('@playwright/test');
const { api } = require('./helpers/app.js');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const STARFALL = '/home/fake/Projects/starfall';
const PLAYGROUND = '/home/fake/Projects/playground';
const WHEELCHAIR = '/home/fake/Projects/wheelchair';

let ctx; let bin;
test.beforeAll(async () => {
  // A fake gh for the done card's pull request gate: no test ever reaches GitHub.
  bin = await makeTemp('browser-verify-gh-');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s' '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefOid":"${'a'.repeat(40)}"}'\n`, { mode: 0o755 });
  const oldPath = process.env.PATH;
  process.env.PATH = `${bin}:${oldPath}`;
  try { ctx = await startWorld({ allowReset: true }); } finally { process.env.PATH = oldPath; }
});
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterAll(async () => { await ctx?.close(); if (bin) await fs.rm(bin, { recursive: true, force: true }); });

const go = (page, route) => page.goto(`${ctx.server.url}/app/${route}`);
const setDefault = async (project, verification) => {
  const res = await api(ctx, '/settings/project-verification', { method: 'PUT', body: { project, verification } });
  expect(res.status).toBe(200);
};
const settings = async () => (await api(ctx, '/settings')).body;
const stored = async (id) => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${id}.json`), 'utf8'));
const noSideScroll = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

// A done card is only taken from a thread with no branch to check.
async function postDone(id, extra = {}) {
  await ctx.patch(id, (t) => { t.branch = null; t.default_branch = null; });
  return ctx.post(id, {
    head: 'a'.repeat(40), kind: 'done', title: 'Dash feel updated', can_do: ['Try the dash'], left_as_is: [],
    note: 'The dash responds sooner and returns control more quickly.', pr_url: 'https://github.com/o/r/pull/7', ...extra,
  });
}

test.describe('Settings, Threads', () => {
  const row = (page, project) => page.locator(`.verify-row[data-project="${project}"]`);
  const choice = (page, project, name) => row(page, project).getByRole('radio', { name });

  test('says so when no project has had a thread, and keeps the legend', async ({ page }) => {
    await go(page, 'settings#threads');
    await expect(page.locator('.verify-empty')).toHaveText('Projects appear here once you start a thread in them.');
    await expect(page.locator('.verify-row')).toHaveCount(0);
    for (const level of ['Full', 'Quick', 'Skip']) await expect(page.locator('.verify-legend')).toContainText(level);
  });

  test('saves one project at a time, says Saved, and keeps it across a reload', async ({ page }) => {
    await ctx.make({ project: STARFALL });
    await ctx.make({ project: PLAYGROUND });
    await setDefault(PLAYGROUND, 'skip');
    await go(page, 'settings#threads');
    await expect(row(page, STARFALL).locator('strong')).toHaveText('starfall');
    await expect(row(page, STARFALL)).toContainText(STARFALL);
    await expect(row(page, STARFALL).getByRole('radio')).toHaveText(['Full', 'Quick', 'Skip']);
    await expect(choice(page, STARFALL, 'Full')).toHaveAttribute('aria-checked', 'true');
    await expect(choice(page, PLAYGROUND, 'Skip')).toHaveAttribute('aria-checked', 'true');

    const request = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/api/settings/project-verification'));
    await choice(page, STARFALL, 'Quick').click();
    expect((await request).postDataJSON()).toEqual({ project: STARFALL, verification: 'quick' });
    await expect(choice(page, STARFALL, 'Quick')).toHaveAttribute('aria-checked', 'true');
    await expect(row(page, STARFALL).locator('.verify-status')).toHaveText('Saved');
    await expect(row(page, PLAYGROUND).locator('.verify-status')).toHaveText('');
    await expect(choice(page, PLAYGROUND, 'Skip')).toHaveAttribute('aria-checked', 'true');
    expect((await settings()).project_verification).toEqual({ [STARFALL]: 'quick', [PLAYGROUND]: 'skip' });

    await page.reload();
    await expect(choice(page, STARFALL, 'Quick')).toHaveAttribute('aria-checked', 'true');
    await choice(page, STARFALL, 'Full').click();
    await expect(row(page, STARFALL).locator('.verify-status')).toHaveText('Saved');
    expect((await settings()).project_verification).toEqual({ [PLAYGROUND]: 'skip' });
  });

  test('a refused save shows on its row and keeps the old choice', async ({ page }) => {
    await ctx.make({ project: STARFALL });
    await go(page, 'settings#threads');
    await page.route('**/api/settings/project-verification', (route) => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ detail: 'disk is full' }) }));
    await choice(page, STARFALL, 'Skip').click();
    await expect(row(page, STARFALL).getByRole('alert')).toHaveText('disk is full');
    await expect(choice(page, STARFALL, 'Full')).toHaveAttribute('aria-checked', 'true');
    await page.unroute('**/api/settings/project-verification');
    await choice(page, STARFALL, 'Skip').click();
    await expect(row(page, STARFALL).locator('.verify-status')).toHaveText('Saved');
    await expect(row(page, STARFALL).getByRole('alert')).toHaveCount(0);
  });

  test('does not scroll sideways on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await ctx.make({ project: '/home/fake/Projects/a-very-long-project-directory-name-that-has-to-wrap-somewhere' });
    await go(page, 'settings#threads');
    await expect(page.locator('.verify-row')).toHaveCount(1);
    await noSideScroll(page);
  });
});

test.describe('New thread', () => {
  const select = (page) => page.getByLabel('Verification', { exact: true });
  const first = (page) => select(page).locator('option').first();

  test.beforeEach(async () => {
    ctx.machine.projects = { found: [{ name: 'starfall', path: STARFALL }, { name: 'playground', path: PLAYGROUND }] };
    await api(ctx, '/settings/preferences', { method: 'PUT', body: { default_project_folder: '~/Projects' } });
    await setDefault(STARFALL, 'quick');
  });

  async function start(page, button) {
    const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/threads'));
    await button.click();
    const body = (await request).postDataJSON();
    await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
    return { body, thread: await stored(new URL(page.url()).searchParams.get('id')) };
  }

  test('the default option follows the picked project', async ({ page }) => {
    await go(page, 'new');
    await expect(first(page)).toHaveText('Project default (Quick)');
    await expect(select(page).locator('option')).toHaveText(['Project default (Quick)', 'Full', 'Quick', 'Skip']);
    await expect(select(page)).toHaveValue('');
    await expect(page.locator('#nt-verification-hint')).toHaveText(/^Quick:/);
    await page.locator('#nt-project').selectOption(PLAYGROUND);
    await expect(first(page)).toHaveText('Project default (Full)');
    await expect(page.locator('#nt-verification-hint')).toHaveText(/^Full:/);
    await select(page).selectOption('skip');
    await expect(page.locator('#nt-verification-hint')).toHaveText(/^Skip:/);
    await page.locator('#nt-project').selectOption(STARFALL);
    await expect(select(page)).toHaveValue('skip');
    await expect(first(page)).toHaveText('Project default (Quick)');
  });

  test('Start sends the override', async ({ page }) => {
    await go(page, 'new');
    await expect(page.locator('#nt-go')).toBeEnabled();
    await select(page).selectOption('skip');
    const made = await start(page, page.locator('#nt-go'));
    expect(made.body).toEqual({ project: STARFALL, machine: 'hub', verification: 'skip' });
    expect(made.thread.verification).toBe('skip');
  });

  test('Start with the project default sends no level', async ({ page }) => {
    await go(page, 'new');
    await expect(page.locator('#nt-go')).toBeEnabled();
    await select(page).selectOption('full');
    await select(page).selectOption('');
    const made = await start(page, page.locator('#nt-go'));
    expect(made.body).toEqual({ project: STARFALL, machine: 'hub' });
    expect(made.thread.verification).toBeNull();
  });

  test('Save for later keeps the override on the stub', async ({ page }) => {
    await go(page, 'new');
    await page.locator('#nt-message').fill('Make the dash feel snappier.');
    await select(page).selectOption('full');
    const made = await start(page, page.locator('#nt-save'));
    expect(made.body).toEqual({ project: STARFALL, machine: 'hub', stub: true, message: 'Make the dash feel snappier.', verification: 'full' });
    expect(made.thread.verification).toBe('full');
  });
});

test.describe('Thread page', () => {
  const control = (page) => page.locator('#head select#verification');
  const shown = (page) => control(page).locator('option:checked');
  const open = async (page, id) => { await go(page, `thread?id=${id}`); await expect(control(page)).toBeVisible(); };

  test('shows an inherited level, then an override, amber for Quick and Skip', async ({ page }) => {
    const made = await ctx.make({ project: STARFALL });
    await setDefault(STARFALL, 'quick');
    await open(page, made.id);
    await expect(shown(page)).toHaveText('Verification: Quick (default)');
    await expect(control(page)).toHaveClass(/amber/);
    await expect(control(page)).toHaveAttribute('title', "Inherited from the project's default");

    const request = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith(`/api/threads/${made.id}/verification`));
    await control(page).selectOption('full');
    expect((await request).postDataJSON()).toEqual({ verification: 'full' });
    await expect(shown(page)).toHaveText('Verification: Full');
    await expect(control(page)).not.toHaveClass(/amber/);
    await expect(control(page)).toHaveAttribute('title', 'Set for this thread');
    await expect.poll(async () => (await stored(made.id)).verification).toBe('full');

    await expect(control(page)).toBeEnabled();
    await control(page).selectOption('skip');
    await expect(shown(page)).toHaveText('Verification: Skip');
    await expect(control(page)).toHaveClass(/amber/);
    await expect.poll(async () => (await stored(made.id)).verification).toBe('skip');

    await expect(control(page)).toBeEnabled();
    await control(page).selectOption('');
    await expect(shown(page)).toHaveText('Verification: Quick (default)');
    await expect.poll(async () => (await stored(made.id)).verification).toBeNull();
    await page.reload();
    await expect(shown(page)).toHaveText('Verification: Quick (default)');
  });

  test('a poll that lands while the save is pending does not undo the new level', async ({ page }) => {
    const made = await ctx.make({ project: STARFALL });
    await setDefault(STARFALL, 'quick');
    await open(page, made.id);
    await expect(shown(page)).toHaveText('Verification: Quick (default)');

    let release; const gate = new Promise((resolve) => { release = resolve; });
    await page.route(`**/api/threads/${made.id}/verification`, async (route) => { await gate; await route.continue(); });
    const isChat = (r) => r.url().endsWith(`/api/threads/${made.id}/chat`);
    await control(page).selectOption('full');
    await expect(control(page)).toBeDisabled();
    // Records every level the header shows from here on, so a brief flip back is caught too.
    await page.evaluate(() => {
      window.__shown = [];
      const read = () => { const o = document.querySelector('#head select#verification option:checked'); if (o) window.__shown.push(o.textContent); };
      read();
      new MutationObserver(read).observe(document.querySelector('#head'), { childList: true, subtree: true });
    });
    // Two polls: the page starts the second only after it has finished with the first.
    for (let i = 0; i < 2; i++) {
      const res = await page.waitForResponse(isChat);
      expect((await res.json()).thread.effective_verification).toBe('quick');
    }
    await expect(shown(page)).toHaveText('Verification: Full');

    release();
    await expect(control(page)).toBeEnabled();
    await page.waitForResponse(isChat);
    await expect(shown(page)).toHaveText('Verification: Full');
    expect([...new Set(await page.evaluate(() => window.__shown))]).toEqual(['Verification: Full']);
  });

  test('a refusal shows in the header and puts the level back', async ({ page }) => {
    const made = await ctx.make({ project: STARFALL });
    await open(page, made.id);
    await page.route(`**/api/threads/${made.id}/verification`, (route) => route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ detail: "can't change verification while verification is running" }) }));
    await control(page).selectOption('skip');
    await expect(page.locator('#head .verify-error')).toHaveText("Verification not changed: can't change verification while verification is running");
    await expect(shown(page)).toHaveText('Verification: Full (default)');
    await expect(control(page)).not.toHaveClass(/amber/);
  });

  for (const [why, title, lock] of [
    ['a verifier is running', 'Locked while verifying', (t) => { t.sessions.push({ ...t.sessions[0], name: `wc-${t.id}-verifier`, role: 'verifier', live: true }); }],
    ['the thread is archived', 'Archived', (t) => { t.archived = true; }],
    ['the thread was handed off', 'Handoff in progress', (t) => { t.handed_off = { at: new Date().toISOString() }; }],
  ]) {
    test(`is disabled and says why when ${why}`, async ({ page }) => {
      const made = await ctx.make({ project: STARFALL });
      await ctx.patch(made.id, lock);
      await open(page, made.id);
      await expect(control(page)).toBeDisabled();
      await expect(control(page)).toHaveAttribute('title', title);
    });
  }

  for (const [level, heading, words] of [
    ['quick', 'Quick-checked', 'One verifier checked the build, tests and main request. No post-done agent check.'],
    ['skip', 'Verification skipped', 'No verification or post-done agent check was run.'],
  ]) {
    test(`a ${level} done card keeps its own label when the thread's level changes`, async ({ page }) => {
      const made = await ctx.make({ project: STARFALL });
      await postDone(made.id, { verification: level });
      await open(page, made.id);
      const status = page.locator('.card-done .done-body .done-status');
      await expect(status.locator('strong')).toHaveText(heading);
      await expect(status.locator('span')).toHaveText(words);

      await control(page).selectOption(level === 'quick' ? 'skip' : 'full');
      await expect(control(page)).toBeEnabled();
      await expect.poll(async () => (await stored(made.id)).verification).not.toBeNull();
      await page.reload();
      await expect(status.locator('strong')).toHaveText(heading);
    });
  }

  test('a done card with no level has no status panel, whatever the thread is set to', async ({ page }) => {
    const made = await ctx.make({ project: STARFALL });
    await postDone(made.id);
    await setDefault(STARFALL, 'skip');
    await open(page, made.id);
    await expect(page.locator('.card-done')).toContainText('Dash feel updated');
    await expect(page.locator('.done-status')).toHaveCount(0);
    await control(page).selectOption('quick');
    await expect(shown(page)).toHaveText('Verification: Quick');
    await page.reload();
    await expect(page.locator('.card-done')).toBeVisible();
    await expect(page.locator('.done-status')).toHaveCount(0);
  });

  test('does not scroll sideways on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const made = await ctx.make({ project: STARFALL });
    await postDone(made.id, { verification: 'quick' });
    await open(page, made.id);
    await expect(page.locator('.done-status')).toBeVisible();
    await noSideScroll(page);
  });
});

test.describe('screenshots against the agreed mockups', () => {
  const out = process.env.WC_SCREENSHOTS;
  test.skip(!out, 'set WC_SCREENSHOTS=<dir> to write them');
  const SIZES = { phone: { width: 390, height: 844 }, desktop: { width: 1280, height: 800 } };
  const shoot = async (page, name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(out, `${name}.png`) });
  };

  for (const [size, viewport] of Object.entries(SIZES)) {
    test(`${size}`, async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'one set of screenshots');
      await fs.mkdir(out, { recursive: true });
      await page.setViewportSize(viewport);
      await ctx.make({ project: PLAYGROUND, title: 'Try a particle effect' });
      await ctx.make({ project: WHEELCHAIR, title: 'Tidy the settings page' });
      await ctx.make({ project: STARFALL, title: 'Level transitions' });
      await setDefault(STARFALL, 'quick');
      await setDefault(PLAYGROUND, 'skip');

      await go(page, 'settings#threads');
      await expect(page.locator('.verify-row')).toHaveCount(3);
      // The section is what the mockup shows; the real Threads page has more rows above it.
      await page.locator('.verify-defaults').evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90));
      await shoot(page, `settings-${size}`);

      ctx.machine.projects = { found: [{ name: 'Starfall', path: STARFALL }] };
      await api(ctx, '/settings/preferences', { method: 'PUT', body: { default_project_folder: '~/Projects' } });
      await go(page, 'new');
      await expect(page.locator('#nt-verification option').first()).toHaveText('Project default (Quick)');
      await page.locator('#nt-message').fill('Make the dash feel snappier.');
      await page.locator('#nt-message').blur();
      await shoot(page, `new-thread-${size}`);

      for (const level of ['quick', 'skip']) {
        const made = await ctx.make({ cli: 'claude', project: STARFALL, title: 'Improve dash feel', verification: level });
        const at = Date.now() - 60000;
        await ctx.timedTranscript(made.id, [
          ['human', 'Make the dash feel snappier.', new Date(at).toISOString()],
          ['assistant', 'Dash acceleration is faster and the recovery window is shorter.', new Date(at + 1000).toISOString()],
        ]);
        await postDone(made.id, { verification: level });
        await go(page, `thread?id=${made.id}`);
        await expect(page.locator('.done-status')).toBeVisible();
        await expect(page.locator('#head select#verification')).toHaveClass(/amber/);
        await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
        await shoot(page, `thread-${level}-${size}`);
      }
    });
  }
});
