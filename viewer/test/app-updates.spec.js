'use strict';

// Settings → Updates against a real isolated server. Preferences are saved for real; the update
// status, check and run routes are stubbed in the page, so nothing checks or installs anything.
// WC_SHOTS_DIR keeps the two mockup screenshots outside the test output.
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { makeDir, startServer } = require('./helpers/server.js');
const { openPage } = require('./helpers/app-views-setup.js');

test.describe.configure({ mode: 'serial' });

let context;
test.beforeAll(async () => {
  const state = await makeDir('app-updates-state-');
  context = { server: await startServer({ stateDir: state }) };
});
test.afterAll(async () => { await context.server.stop(); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const NOT_SERVING = 'Auto-update requires wheelchair to run as a background service. Run ./install.sh --serve on the hub machine to enable it.';
const NO_RETRY = "Auto-update won't retry this version automatically — press Update now to retry.";
const NOT_BACK = 'Wheelchair did not come back within 90 seconds. Reload the page or check the hub machine.';
const SHA = 'a'.repeat(40);

const status = (extra = {}) => ({
  enabled: true, channel: 'main', serving: true, current_sha: 'c'.repeat(40), current_label: 'v0.3.0',
  state: 'update_available', error_phase: null, machine_unreachable: false, update_available: true, ahead_of_release: false,
  target_sha: SHA, target_label: 'v0.4.0', last_failed_sha: null, last_failed_error: null, last_attempted_sha: null,
  last_checked_at: new Date(Date.now() - 10 * 60_000 - 5000).toISOString(), updated_at: null,
  pending_auto_update: false, deferred_reason: null, note: null, error: null,
  busy: { busy: false, count: 0, threads: [] }, updates_revision: 'boot1:1', ...extra,
});
const updating = (extra = {}) => status({ state: 'updating', update_available: false, ...extra });
const upToDate = (extra = {}) => status({ state: 'up_to_date', update_available: false, current_label: 'v0.4.0', ...extra });

// `world.status` is what GET answers; null drops the connection. `world.post` answers POSTs.
async function stub(page, first) {
  const world = { status: first, gets: 0, posts: [], post: () => ({ status: 200, json: world.status }) };
  await page.route(/\/wheelchair\/api\/settings\/updates(\/(check|run))?$/, async (route) => {
    const request = route.request();
    if (request.method() === 'GET') {
      world.gets += 1;
      return world.status ? route.fulfill({ json: world.status }) : route.abort('connectionrefused');
    }
    const action = request.url().split('/').pop();
    world.posts.push({ action, body: request.postDataJSON() });
    return route.fulfill(world.post(action, request.postDataJSON()));
  });
  return world;
}

const open = (page) => openPage(page, context, '/app/settings#updates');
const block = (page) => page.locator('.block[data-block="updates"]');
const headline = (page) => block(page).locator('.status-title');
const updateNow = (page) => block(page).getByRole('button', { name: 'Update now', exact: true });
const checkNow = (page) => block(page).getByRole('button', { name: 'Check now', exact: true });
const autoSwitch = (page) => page.getByRole('switch', { name: 'Auto-update' });
const channel = (page, name) => page.getByRole('radiogroup', { name: 'Update channel' }).getByRole('radio', { name, exact: true });

// Move the fake clock until the page asks for the status again.
async function nextRead(page, world) {
  const before = world.gets;
  await expect.poll(async () => {
    if (world.gets === before) await page.clock.runFor(3100);
    return world.gets > before;
  }, { timeout: 5000 }).toBe(true);
}

test.describe('desktop', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('Updates is the tenth category and its preferences save and survive a reload', async ({ page }) => {
    await stub(page, status());
    await openPage(page, context, '/app/settings');
    const links = page.locator('#sections a');
    await expect(links).toHaveCount(10);
    await expect(links.nth(9)).toHaveText('Updates');
    await links.nth(9).click();
    await expect(page.locator('.catview h1')).toHaveText('Updates');
    await expect(page.locator('.catview .lede')).toHaveText('Keep wheelchair up to date on the hub machine.');

    await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'false');
    await expect(channel(page, 'Releases only')).toHaveAttribute('aria-checked', 'true');
    const saved = () => page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/settings/preferences'));
    let write = saved();
    await autoSwitch(page).click();
    expect((await write).postDataJSON()).toEqual({ auto_update: { enabled: true } });
    await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'true');
    write = saved();
    await channel(page, 'Main (latest changes)').click();
    expect((await write).postDataJSON()).toEqual({ auto_update: { channel: 'main' } });
    await expect(channel(page, 'Main (latest changes)')).toHaveAttribute('aria-checked', 'true');

    await page.reload();
    await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await expect(channel(page, 'Main (latest changes)')).toHaveAttribute('aria-checked', 'true');
  });

  test('update available, Check now, and the open tab picking up a later result', async ({ page }) => {
    await page.clock.install();
    const world = await stub(page, status({ state: 'idle', update_available: false, last_checked_at: null }));
    await open(page);
    await expect(headline(page)).toHaveText('Not checked yet');
    await expect(block(page)).toContainText('Current version: v0.3.0 · Last checked never');

    world.post = () => { world.status = status({ pending_auto_update: true }); return { json: world.status }; };
    await checkNow(page).click();
    await expect(headline(page)).toHaveText('Update available: v0.4.0');
    expect(world.posts.map((p) => p.action)).toEqual(['check']);
    await expect(block(page)).toContainText('Last checked 10 minutes ago');
    await expect(block(page)).toContainText('Waiting for active turns to finish');
    await expect(updateNow(page)).toBeEnabled();

    // A runner that finished without the page ever seeing `updating`, long after the revision was
    // last seen to move: only the tick's own read can find it.
    await nextRead(page, world);
    await nextRead(page, world);
    world.status = upToDate();
    await nextRead(page, world);
    await expect(headline(page)).toHaveText('Up to date · v0.4.0');
  });

  test('ahead of release disables Update now and shows the note', async ({ page }) => {
    await stub(page, status({ state: 'ahead_of_release', ahead_of_release: true, update_available: false, target_label: 'v0.2.0', note: 'Switch to Main to follow the latest changes.' }));
    await open(page);
    await expect(headline(page)).toHaveText('Ahead of latest release (v0.2.0)');
    await expect(block(page)).toContainText('Switch to Main to follow the latest changes.');
    await expect(updateNow(page)).toBeDisabled();
    await expect(checkNow(page)).toBeEnabled();
  });

  test('a hub that is not serving says so and only allows Check now', async ({ page }) => {
    await stub(page, status({ serving: false }));
    await open(page);
    await expect(block(page).locator('.alert')).toHaveText(NOT_SERVING);
    await expect(updateNow(page)).toBeDisabled();
    await expect(checkNow(page)).toBeEnabled();
  });

  test('a preserved failure shows, with the no-retry line only when auto-update would have retried', async ({ page }) => {
    const failed = { error: 'install.sh failed: disk full', error_phase: 'run' };
    const world = await stub(page, status({ ...failed, last_attempted_sha: SHA }));
    await open(page);
    const alert = block(page).locator('.alert');
    await expect(headline(page)).toHaveText('Update available: v0.4.0');
    await expect(alert).toContainText('install.sh failed: disk full');
    await expect(alert).toContainText(NO_RETRY);

    for (const extra of [{ enabled: false, last_attempted_sha: SHA }, { target_sha: null, last_attempted_sha: null }, { last_attempted_sha: 'b'.repeat(40) }]) {
      world.status = status({ ...failed, last_attempted_sha: SHA });
      await page.reload();
      await expect(alert).toContainText(NO_RETRY);
      world.status = status({ ...failed, ...extra });
      await page.reload();
      await expect(alert).toContainText('install.sh failed: disk full');
      await expect(alert).not.toContainText(NO_RETRY);
    }

    world.status = status({ ...failed, state: 'error', update_available: false });
    await page.reload();
    await expect(headline(page)).toHaveText('Update failed');
    await expect(alert).toContainText('install.sh failed: disk full');
    await expect(block(page)).not.toContainText('Update available: v0.4.0');

    world.status = status({ ...failed, state: 'error' });
    await page.reload();
    await expect(headline(page)).toHaveText('Update failed');
    await expect(block(page)).toContainText('Last checked 10 minutes ago · Update available: v0.4.0');
  });

  test('Update now with the hub machine unreachable shows the error at once and keeps the buttons', async ({ page }) => {
    const world = await stub(page, status());
    world.post = () => {
      world.status = status({ state: 'error', error_phase: 'status', machine_unreachable: true, error: 'Hub machine service is unreachable' });
      return { status: 200, json: world.status };
    };
    await open(page);
    await expect(headline(page)).toHaveText('Update available: v0.4.0');
    await updateNow(page).click();
    await expect(headline(page)).toHaveText('Update failed');
    await expect(block(page).locator('.alert')).toContainText('Hub machine service is unreachable');
    await expect(block(page)).not.toContainText('Restarting wheelchair…');
    await expect(updateNow(page)).toBeEnabled();
    await expect(checkNow(page)).toBeEnabled();
    expect(world.posts).toEqual([{ action: 'run', body: {} }]);
  });

  test('a refused update shows the reason', async ({ page }) => {
    const world = await stub(page, status());
    world.post = () => ({ status: 409, json: { error: 'dirty_tree', message: 'There are uncommitted changes in the wheelchair folder.' } });
    await open(page);
    await updateNow(page).click();
    await expect(block(page).locator('.alert')).toContainText('There are uncommitted changes in the wheelchair folder.');
    await expect(block(page).locator('.alert')).not.toContainText('dirty_tree');
  });

  test('Update now with agents mid-turn warns, Cancel dismisses and Update anyway forces', async ({ page }) => {
    const world = await stub(page, status({ error: 'The last install stopped: uncommitted changes on the hub.', error_phase: 'run' }));
    let count = 1;
    world.post = (action, body) => {
      if (!body.force) return { status: 409, json: { error: 'active_turns', message: 'busy', count, threads: [{ id: 't1', title: 'Fix the parser' }] } };
      world.status = updating();
      return { status: 202, json: world.status };
    };
    await open(page);
    const confirm = block(page).locator('.up-confirm');
    await expect(confirm).toHaveCount(0);
    await updateNow(page).click();
    await expect(confirm).toContainText('1 agent is currently mid-turn');
    await expect(confirm).toContainText('Fix the parser');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toHaveCount(0);
    expect(world.posts).toEqual([{ action: 'run', body: {} }]);

    count = 3;
    await updateNow(page).click();
    await expect(confirm).toContainText('3 agents are currently mid-turn');
    await page.mouse.move(0, 0);
    await page.screenshot({ path: shot('auto-update-T3-desktop.png') });
    await confirm.getByRole('button', { name: 'Update anyway' }).click();
    await expect(headline(page)).toHaveText('Updating to v0.4.0…');
    expect(world.posts.at(-1)).toEqual({ action: 'run', body: { force: true } });
    await expect(confirm).toHaveCount(0);
    await expect(updateNow(page)).toBeDisabled();
    await expect(checkNow(page)).toBeDisabled();
  });

  test('a restart: disconnects wait, healthy answers reset the wait, and the same boot repaints', async ({ page }) => {
    await page.clock.install();
    const world = await stub(page, updating());
    await open(page);
    await expect(headline(page)).toHaveText('Updating to v0.4.0…');
    await page.evaluate(() => { window.notReloaded = true; });

    world.status = null;
    await nextRead(page, world);
    await expect(headline(page)).toHaveText('Restarting wheelchair…');
    await page.clock.runFor(60_000);

    // A new viewer that is still updating: no reload, and the 90 seconds start over.
    world.status = updating({ updates_revision: 'boot2:1' });
    await nextRead(page, world);
    await expect(headline(page)).toHaveText('Updating to v0.4.0…');

    world.status = status({ state: 'error', error_phase: 'status', machine_unreachable: true, error: 'Hub machine service is unreachable' });
    await nextRead(page, world);
    await expect(headline(page)).toHaveText('Restarting wheelchair…');
    await expect(block(page).locator('.alert')).toHaveCount(0);
    await page.clock.runFor(60_000);
    await expect(headline(page)).toHaveText('Restarting wheelchair…');
    await expect(block(page)).not.toContainText(NOT_BACK);

    world.status = upToDate();
    await nextRead(page, world);
    await expect(headline(page)).toHaveText('Up to date · v0.4.0');
    await expect(updateNow(page)).toBeEnabled();
    expect(await page.evaluate(() => window.notReloaded)).toBe(true);
    // The old deadline is gone.
    await page.clock.runFor(100_000);
    await expect(block(page)).not.toContainText(NOT_BACK);
  });

  test('a restart onto a new boot reloads the page', async ({ page }) => {
    await page.clock.install();
    const world = await stub(page, updating());
    await open(page);
    await expect(headline(page)).toHaveText('Updating to v0.4.0…');
    await page.evaluate(() => { window.notReloaded = true; });
    world.status = upToDate({ updates_revision: 'boot2:1' });
    await nextRead(page, world);
    await expect.poll(() => page.evaluate(() => window.notReloaded === true).catch(() => true), { timeout: 5000 }).toBe(false);
    await expect(headline(page)).toHaveText('Up to date · v0.4.0');
  });

  test('90 seconds without an answer gives up and offers a reload', async ({ page }) => {
    await page.clock.install();
    const world = await stub(page, updating());
    await open(page);
    await expect(headline(page)).toHaveText('Updating to v0.4.0…');
    world.status = null;
    await nextRead(page, world);
    await expect(headline(page)).toHaveText('Restarting wheelchair…');
    await page.clock.runFor(80_000);
    await expect(block(page)).not.toContainText(NOT_BACK);
    await page.clock.runFor(11_000);
    await expect(block(page).locator('.alert')).toHaveText(NOT_BACK);
    await expect(updateNow(page)).toBeEnabled();
    await expect(checkNow(page)).toBeEnabled();
    await expect(block(page).getByRole('button', { name: 'Reload page' })).toBeVisible();

    const reads = world.gets;
    await page.clock.runFor(30_000);
    expect(world.gets).toBe(reads);

    await page.evaluate(() => { window.notReloaded = true; });
    await block(page).getByRole('button', { name: 'Reload page' }).click();
    await expect.poll(() => page.evaluate(() => window.notReloaded === true).catch(() => true), { timeout: 5000 }).toBe(false);
  });

  test('leaving the category stops the restart watch', async ({ page }) => {
    await page.clock.install();
    const world = await stub(page, updating());
    await open(page);
    await expect(headline(page)).toHaveText('Updating to v0.4.0…');
    await nextRead(page, world);
    await page.locator('#sections a[data-section="threads"]').click();
    await expect(page.locator('.catview h1')).toHaveText('Threads');
    const reads = world.gets;
    await page.clock.runFor(30_000);
    expect(world.gets).toBe(reads);
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the Updates view fits, with the category list one step back', { tag: '@firefox' }, async ({ page }) => {
    await stub(page, status());
    await open(page);
    // The mockup's settings: auto-update on, following Main.
    if (await autoSwitch(page).getAttribute('aria-checked') !== 'true') await autoSwitch(page).click();
    await channel(page, 'Main (latest changes)').click();
    await expect(autoSwitch(page)).toHaveAttribute('aria-checked', 'true');
    await expect(headline(page)).toHaveText('Update available: v0.4.0');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    const [text, control] = await Promise.all([block(page).locator('.up-switch-row .what').boundingBox(), autoSwitch(page).boundingBox()]);
    expect(control.x).toBeGreaterThanOrEqual(text.x + text.width);
    await page.reload();
    await expect(headline(page)).toHaveText('Update available: v0.4.0');
    await page.screenshot({ path: shot('auto-update-T3-mobile.png') });
    await page.locator('.panel .back').click();
    await expect(page.locator('.cat-link')).toHaveCount(10);
    await expect(page.locator('.cat-link[data-category="updates"]')).toContainText('Auto-update, release channel and manual updates');
  });
});

function shot(name) {
  return process.env.WC_SHOTS_DIR ? path.join(process.env.WC_SHOTS_DIR, name) : test.info().outputPath(name);
}
