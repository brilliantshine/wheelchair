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

test.describe('Projects verification defaults', () => {
  const openProject = (page, project) => go(page, `projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings`);
  const choice = (page, name) => page.locator('#verify-levels').getByRole('radio', { name, exact: true });

  test('saves the normalized path and retains the default across reload', async ({ page }) => {
    const project = `${STARFALL}/`;
    await openProject(page, project);
    await expect(page.locator('section[aria-labelledby="verification-heading"] .proj-legend')).toContainText('Full');
    await expect(choice(page, 'Full')).toHaveAttribute('aria-checked', 'true');
    const request = page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/api/settings/project-verification'));
    await choice(page, 'Quick').click();
    expect((await request).postDataJSON()).toEqual({ project: STARFALL, verification: 'quick' });
    await expect(page.locator('#verify-status')).toHaveText('Saved');
    await page.reload();
    await expect(choice(page, 'Quick')).toHaveAttribute('aria-checked', 'true');
  });

  test('a refused save shows an error and restores the old choice', async ({ page }) => {
    await openProject(page, STARFALL);
    await page.route('**/api/settings/project-verification', route => route.fulfill({ status: 500, json: { detail: 'disk is full' } }));
    await choice(page, 'Skip').click();
    await expect(page.locator('#verify-status')).toHaveText('disk is full');
    await expect(choice(page, 'Full')).toHaveAttribute('aria-checked', 'true');
  });

  test('does not scroll sideways on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openProject(page, '/home/fake/Projects/a-very-long-project-directory-name-that-has-to-wrap-somewhere');
    await expect(choice(page, 'Full')).toBeVisible();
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
  const open = async (page, id) => { await go(page, `thread?id=${id}`); if (page.viewportSize().width < 900) await page.locator('#head-menu-toggle').click(); await expect(control(page)).toBeVisible(); };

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
    // Force unconditional chat reads during the held save so two real stale JSON polls land.
    await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
      const headers = { ...route.request().headers() };
      delete headers['if-none-match'];
      await route.continue({ headers });
    });
    const isChat = (r) => r.url().endsWith(`/api/threads/${made.id}/chat`);
    try {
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
        expect(res.status()).toBe(200);
        expect((await res.json()).thread.effective_verification).toBe('quick');
      }
      await expect(shown(page)).toHaveText('Verification: Full');

      release();
      await expect(control(page)).toBeEnabled();
      await page.waitForResponse(isChat);
      await expect(shown(page)).toHaveText('Verification: Full');
      expect([...new Set(await page.evaluate(() => window.__shown))]).toEqual(['Verification: Full']);
    } finally {
      release();
      await page.unrouteAll({ behavior: 'ignoreErrors' });
    }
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

      await go(page, `projects?machine=hub&project=${encodeURIComponent(STARFALL)}&tab=settings`);
      await expect(page.locator('section[aria-labelledby="verification-heading"]')).toBeVisible();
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

test('shared path names the other machine and an active save survives a settings poll', async ({ page }) => {
  let rev = 1, release;
  const gate = new Promise(resolve => { release = resolve; });
  await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hearth', hub: true, reachable: true, sessions: [] }, { machine: 'studio', reachable: true, sessions: [] }] }));
  await page.route('**/api/settings/revision', r => r.fulfill({ json: { settings: `boot:${rev}` } }));
  await page.route('**/api/settings/projects', r => r.fulfill({ json: { settings_revision: `boot:${rev}`, project_verification: {}, default_project_folder: rev === 1 ? '/old' : '/new', saved_dirs: [{ machine: 'hub', path: STARFALL, name: 'starfall' }, { machine: 'studio', path: STARFALL, name: 'starfall' }, ...(rev === 2 ? [{ machine: 'hub', path: '/new/repo', name: 'new repo' }] : [])] } }));
  await page.route('**/api/settings/project-verification', async r => { await gate; await r.fulfill({ json: {} }); });
  try {
    await go(page, `projects?machine=hub&project=${encodeURIComponent(STARFALL)}&tab=settings`);
    await expect(page.locator('#verify-shared')).toHaveText('Shared with studio (same path).');
    await page.locator('#verify-levels').getByRole('radio', { name: 'Quick' }).click();
    rev = 2;
    await expect(page.locator('#side-projects')).toContainText('new repo', { timeout: 12000 });
    await expect(page.locator('#verify-levels').getByRole('radio', { name: 'Quick' })).toHaveAttribute('aria-checked', 'true');
  } finally { release(); }
  await expect(page.locator('#verify-status')).toHaveText('Saved');
});

test('a settings poll spanning a completed verification write cannot restore the old radio', async ({ page }) => {
  await page.addInitScript(() => { const original = window.setInterval; window.__ticks = []; window.setInterval = (fn, ms, ...args) => { if (ms === 5000) window.__ticks.push(fn); return original(fn, ms, ...args); }; });
  let revision = 1, calls = 0, release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/settings/revision', r => r.fulfill({ json: { settings: `boot:${revision}` } }));
  await page.route('**/api/settings/projects', async r => {
    const n = ++calls;
    if (n === 2) await held;
    await r.fulfill({ json: { settings_revision: `boot:${n}`, project_verification: {}, saved_dirs: n === 2 ? [{ machine: 'hub', path: '/new', name: 'new folder' }] : [], default_project_folder: n === 2 ? '/new' : '/old' } });
  });
  await page.route('**/api/settings/project-verification', r => r.fulfill({ json: {} }));
  try {
    await go(page, `projects?machine=hub&project=${encodeURIComponent(STARFALL)}&tab=settings`);
    await expect(page.locator('#verify-levels').getByRole('radio', { name: 'Full' })).toBeEnabled();
    revision = 2;
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect.poll(() => calls).toBe(2);
    await page.locator('#verify-levels').getByRole('radio', { name: 'Quick' }).click();
    await expect(page.locator('#verify-status')).toHaveText('Saved');
    release();
    await expect(page.locator('#side-projects')).toContainText('new folder');
    await expect(page.locator('#verify-levels').getByRole('radio', { name: 'Quick' })).toHaveAttribute('aria-checked', 'true');
  } finally { release(); }
});


test('a dropped committed verification response reconciles on the next poll', async ({ page }) => {
  await page.addInitScript(() => { const original = window.setInterval; window.__ticks = []; window.setInterval = (fn, ms, ...args) => { if (ms === 5000) window.__ticks.push(fn); return original(fn, ms, ...args); }; });
  let revision = 1, settingsCalls = 0, committed = false, release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/settings/revision', r => r.fulfill({ json: { settings: `boot:${revision}` } }));
  await page.route('**/api/settings/projects', r => { settingsCalls++; return r.fulfill({ json: { settings_revision: `boot:${revision}`, project_verification: committed ? { [STARFALL]: 'quick' } : {}, saved_dirs: [] } }); });
  await page.route('**/api/settings/project-verification', async r => {
    expect(r.request().postDataJSON()).toEqual({ project: STARFALL, verification: 'quick' });
    committed = true; revision = 2;
    await held;
    await r.abort();
  });
  const radio = name => page.locator('#verify-levels').getByRole('radio', { name, exact: true });
  try {
    await go(page, `projects?machine=hub&project=${encodeURIComponent(STARFALL)}&tab=settings`);
    await expect(radio('Full')).toHaveAttribute('aria-checked', 'true');
    await radio('Quick').click();
    await expect.poll(() => committed).toBe(true);
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect.poll(() => settingsCalls).toBeGreaterThanOrEqual(2);
    await expect(radio('Quick')).toHaveAttribute('aria-checked', 'true');
    release();
    await expect(page.locator('#verify-status')).toHaveText('Could not reach the hub.');
    await expect(radio('Full')).toHaveAttribute('aria-checked', 'true');
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(radio('Quick')).toHaveAttribute('aria-checked', 'true');
    await expect.poll(() => settingsCalls).toBeGreaterThanOrEqual(3);
  } finally { release(); }
});
