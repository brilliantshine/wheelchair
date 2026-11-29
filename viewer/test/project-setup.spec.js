'use strict';

// Setting up a project from the New thread screen (docs/plans/project-setup-clone, §3): New project,
// Clone from GitHub, the folder browser, duplicate routing, late answers and the Projects link.
// The hub is real; the machine service is the fake from helpers/app-machine.js.
const { test, expect } = require('@playwright/test');
const { close, setup } = require('./helpers/app.js');
const { signIn } = require('./helpers/app-threads-world');

let ctx;
const ALPHA = { name: 'alpha', path: '/home/fake/code/alpha' };
const BETA = { name: 'beta', path: '/home/fake/code/beta' };

const setFolder = (page, folder) => page.evaluate((folder) => fetch('/wheelchair/api/settings/preferences', {
  method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default_project_folder: folder }),
}), folder);

test.beforeAll(async () => { ctx = await setup({ allowReset: true }); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  ctx.machine.projects = { found: [ALPHA, BETA] };
  await signIn(page, ctx);
  await setFolder(page, '~/code');
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await close(ctx); });

const open = async (page, query = '') => {
  await page.goto(`${ctx.server.url}/app/new${query}`);
  await expect(page.locator('#nt-project option').first()).toBeAttached();
};
const sent = (key) => ctx.machine.calls.filter((c) => c.path === `/v1/projects/${key}`).map((c) => c.body);
const made = (path, extra = {}) => ({ status: 201, body: { duplicate: false, project: { name: path.split('/').pop(), path }, ...extra } });
const dup = (project, reason) => ({ status: 200, body: { duplicate: true, reason, project } });
const noSideScroll = async (page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
};
async function draft(page) {
  await page.locator('#nt-message').fill('keep this draft');
  await page.locator('#attachment-input').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('n') });
}
async function expectDraft(page) {
  await expect(page.locator('#nt-message')).toHaveValue('keep this draft');
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
}

// ---- New project -----------------------------------------------------------------------------

test('New project: private by default, no checkbox, selects the project and folds the card', async ({ page }) => {
  ctx.machine.projectSetupReplies.init = made('/home/fake/code/fresh');
  await open(page);
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'false');
  await draft(page);
  await page.locator('#setup-toggle').click();
  await expect(page.locator('#tab-new')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#init-visibility')).toHaveValue('private');
  await expect(page.locator('#init-visibility option')).toHaveText(['Private', 'Public']);
  await expect(page.locator('.setup input[type="checkbox"]')).toHaveCount(0);
  await page.locator('#init-path').fill('  ~/code/fresh ');
  await page.locator('#init-go').click();
  await expect(page.locator('#nt-project')).toHaveValue('/home/fake/code/fresh');
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#init-path')).toHaveValue('');
  await expect(page.locator('#nt-duplicate-notice')).toBeHidden();
  await expectDraft(page);
  expect(sent('init')).toMatchObject([{ path: '~/code/fresh', visibility: 'private' }]);
});

test('New project: Public is sent; a 409 and a 400 stay inline with the fields kept', async ({ page }) => {
  ctx.machine.projectSetupReplies.init = [
    { status: 409, body: { error: '/home/fake/code/full already has files.' } },
    { status: 400, body: { error: 'GitHub CLI (gh) is not signed in on this machine.' } },
  ];
  await open(page, '?setup=new');
  await page.locator('#init-path').fill('~/code/full');
  await page.locator('#init-visibility').selectOption('public');
  await page.locator('#init-go').click();
  await expect(page.locator('#init-error')).toHaveText('/home/fake/code/full already has files.');
  await expect(page.locator('#init-path')).toHaveValue('~/code/full');
  await expect(page.locator('#init-visibility')).toHaveValue('public');
  await expect(page.locator('#init-go')).toBeEnabled();
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'true');
  await page.locator('#init-go').click();
  await expect(page.locator('#init-error')).toHaveText('GitHub CLI (gh) is not signed in on this machine.');
  expect(sent('init')[0]).toMatchObject({ visibility: 'public' });
  await expect(page.locator('#nt-project')).toHaveValue(ALPHA.path);
});

// ---- Clone from GitHub -----------------------------------------------------------------------

test('Clone: the hint follows the typed URL, and a blank folder uses the default', async ({ page }) => {
  ctx.machine.projectSetupReplies.clone = made('/home/fake/code/widget');
  await open(page, '?setup=clone');
  await expect(page.locator('#tab-clone')).toHaveAttribute('aria-selected', 'true');
  const hint = page.locator('#clone-hint');
  await expect(hint).toHaveText('If left blank: ~/code/<repo>');
  for (const [url, name] of [
    ['https://github.com/acme/widget', 'widget'], ['git@github.com:acme/gad.get.git', 'gad.get'],
    ['ssh://git@github.com/acme/gizmo.git/', 'gizmo'], ['acme/.github', '.github'],
    ['https://GitHub.com/acme/widget', 'widget'], ['https://github.com/acme/widget.GIT', 'widget'],
    ['https://gitlab.com/acme/widget', '<repo>'], ['https://github.com/acme', '<repo>'], ['acme/widget', 'widget'],
  ]) {
    await page.locator('#clone-url').fill(url);
    await expect(hint, url).toHaveText(`If left blank: ~/code/${name}`);
  }
  await draft(page);
  await page.locator('#clone-go').click();
  await expect(page.locator('#nt-project')).toHaveValue('/home/fake/code/widget');
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#clone-url')).toHaveValue('');
  await expectDraft(page);
  expect(sent('clone')[0]).toMatchObject({ url: 'acme/widget' });
  expect(sent('clone')[0]).not.toHaveProperty('folder');
});

test('Clone: a chosen folder is sent; a 400 and a timeout stay inline', async ({ page }) => {
  ctx.machine.projectSetupReplies.clone = [
    { status: 400, body: { error: 'Enter a valid GitHub repository URL.' } },
    { status: 504, body: { error: 'Clone timed out before finishing.' } },
  ];
  await open(page, '?setup=clone');
  await page.locator('#clone-url').fill('nonsense');
  await page.locator('#clone-folder').fill('~/code/here');
  await page.locator('#clone-go').click();
  await expect(page.locator('#clone-error')).toHaveText('Enter a valid GitHub repository URL.');
  await page.locator('#clone-go').click();
  await expect(page.locator('#clone-error')).toHaveText('Clone timed out before finishing.');
  await expect(page.locator('#clone-url')).toHaveValue('nonsense');
  await expect(page.locator('#clone-go')).toBeEnabled();
  expect(sent('clone')[0]).toMatchObject({ folder: '~/code/here' });
});

test('Clone: with no default folder the hint says where to set one', async ({ page }) => {
  await setFolder(page, '');
  await page.goto(`${ctx.server.url}/app/new?setup=clone`);
  await expect(page.locator('#clone-hint')).toHaveText('Set a default project folder in Settings, or enter a destination folder.');
  await expect(page.locator('#clone-hint a')).toHaveAttribute('href', '/wheelchair/app/settings#threads');
});

test('a result the picker does not offer is reported inline', async ({ page }) => {
  await page.route('**/api/projects/clone', (route) => route.fulfill({ json: { duplicate: true, reason: 'path', project: { path: '/srv/ghost', name: 'ghost' } } }));
  await open(page, '?setup=clone');
  await page.locator('#clone-url').fill('acme/ghost');
  await page.locator('#clone-go').click();
  await expect(page.locator('#clone-error')).toContainText('/srv/ghost is on this machine, but it could not be selected.');
  await expect(page.locator('#nt-duplicate-notice')).toBeHidden();
});

// ---- Folder browser --------------------------------------------------------------------------

const listing = (input, url) => {
  const target = url.searchParams.get('path');
  if (target === '/home/fake/code/work') {
    return { root: '/home/fake/code', path: target, parent: '/home/fake/code', dirs: [{ name: 'api', path: target + '/api', is_git: false }] };
  }
  return { root: '/home/fake/code', path: '/home/fake/code', parent: null, dirs: [
    { name: 'alpha', path: ALPHA.path, is_git: true }, { name: 'work', path: '/home/fake/code/work', is_git: false },
  ] };
};

test('Browse: into a folder, Up, the git badge, and Use this folder', async ({ page }) => {
  ctx.machine.projectSetupReplies.browse = listing;
  await open(page, '?setup=new');
  const browser = page.locator('#folder-browser');
  const rows = page.locator('#fb-list button');
  const browse = page.locator('#panel-new .browse-btn');
  await browse.click();
  await expect(page.locator('#fb-path')).toHaveText('/home/fake/code');
  await expect(rows.locator('.fb-name')).toHaveText(['alpha', 'work']);
  await expect(rows.nth(0).locator('.badge')).toHaveText('git');
  await expect(rows.nth(1).locator('.badge')).toHaveCount(0);
  await expect(page.locator('#fb-up')).toBeHidden();
  await rows.nth(1).click();
  await expect(page.locator('#fb-path')).toHaveText('/home/fake/code/work');
  await expect(rows.locator('.fb-name')).toHaveText(['api']);
  await page.locator('#fb-up').click();
  await expect(page.locator('#fb-path')).toHaveText('/home/fake/code');
  await rows.nth(1).click();
  await expect(page.locator('#fb-path')).toHaveText('/home/fake/code/work');
  await page.locator('#fb-use').click();
  await expect(page.locator('#init-path')).toHaveValue('/home/fake/code/work');
  await expect(browser).toBeHidden();
  // The same browser serves the Clone destination, and Browse closes it again.
  await page.locator('#tab-clone').click();
  const cloneBrowse = page.locator('#panel-clone .browse-btn');
  await cloneBrowse.click();
  await expect(page.locator('#panel-clone #folder-browser')).toBeVisible();
  await page.locator('#fb-use').click();
  await expect(page.locator('#clone-folder')).toHaveValue('/home/fake/code');
  await expect(page.locator('#init-path')).toHaveValue('/home/fake/code/work');
  await cloneBrowse.click();
  await expect(browser).toBeVisible();
  await cloneBrowse.click();
  await expect(browser).toBeHidden();
});

test('Browse: a refusal shows in the browser; a late listing after closing is dropped', async ({ page }) => {
  let release; const held = new Promise((resolve) => { release = resolve; });
  ctx.machine.projectSetupReplies.browse = [
    { status: 400, body: { error: 'path is outside the default project folder' } },
    async () => { await held; return listing({}, new URL('http://x/?path=')); },
  ];
  await open(page, '?setup=new');
  const browse = page.locator('#panel-new .browse-btn');
  await browse.click();
  await expect(page.locator('#fb-error')).toHaveText('path is outside the default project folder');
  await expect(page.locator('#fb-use')).toBeDisabled();
  await browse.click();
  const answered = page.waitForResponse((r) => r.url().includes('/projects/browse'));
  await browse.click();
  await expect(page.locator('#fb-status')).toHaveText('Loading…');
  await page.locator('#tab-clone').click();
  await expect(page.locator('#folder-browser')).toBeHidden();
  release();
  await answered;
  await page.waitForTimeout(200);
  await expect(page.locator('#fb-list li')).toHaveCount(0);
  await expect(page.locator('#folder-browser')).toBeHidden();
});

// ---- Duplicates ------------------------------------------------------------------------------

async function expectNotice(page, text) {
  await expect(page.locator('#nt-duplicate-notice')).toBeVisible();
  await expect(page.locator('#nt-duplicate-notice strong')).toHaveText('Duplicate detected');
  await expect(page.locator('#nt-duplicate-text')).toHaveText(text);
  await expect(page.locator('#nt-duplicate-path')).toHaveText(BETA.path);
  await expect(page.locator('#nt-duplicate-link')).toHaveText('Open its Projects page');
  await expect(page.locator('#nt-duplicate-link')).toHaveAttribute('href',
    `/wheelchair/app/projects?machine=hub&project=${encodeURIComponent(BETA.path)}`);
  await expect(page.locator('#nt-project')).toHaveValue(BETA.path);
}
const BY_ORIGIN = 'This repository already exists on this machine and has been selected for you.';
const BY_PATH = 'This folder is already a project on this machine and has been selected for you.';

test('a duplicate clone selects the existing project, keeps the draft, and clears on a Project change', async ({ page }) => {
  ctx.machine.projectSetupReplies.clone = dup(BETA, 'origin');
  await open(page, '?setup=clone');
  await expect(page.locator('#nt-project')).toHaveValue(ALPHA.path);
  await draft(page);
  await page.locator('#clone-url').fill('acme/beta');
  await page.locator('#clone-go').click();
  await expectNotice(page, BY_ORIGIN);
  await expectDraft(page);
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#clone-url')).toHaveValue('acme/beta');
  await page.locator('#nt-project').selectOption(ALPHA.path);
  await expect(page.locator('#nt-duplicate-notice')).toBeHidden();
});

test('a duplicate New project says the folder is already a project', async ({ page }) => {
  ctx.machine.projectSetupReplies.init = dup(BETA, 'path');
  await open(page, '?setup=new');
  await draft(page);
  await page.locator('#init-path').fill(BETA.path);
  await page.locator('#init-go').click();
  await expectNotice(page, BY_PATH);
  await expectDraft(page);
});

test('a duplicate on Save existing folder shows the notice and saves nothing', async ({ page }) => {
  ctx.machine.projectSetupReplies['check-duplicate'] = { duplicate: true, reason: 'origin', project: BETA };
  await open(page, '?setup=saved');
  await draft(page);
  await page.locator('#add-name').fill('again');
  await page.locator('#add-path').fill('~/again');
  await page.locator('#add-go').click();
  await expectNotice(page, BY_ORIGIN);
  await expectDraft(page);
  await expect(page.locator('#saved-list li')).toHaveCount(0);
});

// Two machines, answered by hand: the hub with two projects and `other` with one.
async function twoMachines(page) {
  await page.route('**/api/new-thread?machine=*', (route) => {
    const machine = new URL(route.request().url()).searchParams.get('machine');
    const found = machine === 'hub' ? [ALPHA, BETA] : [{ name: 'elsewhere', path: '/srv/elsewhere' }];
    route.fulfill({ json: { machine, machines: ['hub', 'other'], default_folder: '~/code', saved: [], found, previous: [] } });
  });
}

test('the notice clears on a Machine change', async ({ page }) => {
  await twoMachines(page);
  await page.route('**/api/projects/clone', (route) => route.fulfill({ json: { duplicate: true, reason: 'origin', project: BETA } }));
  await open(page, '?setup=clone');
  await page.locator('#clone-url').fill('acme/beta');
  await page.locator('#clone-go').click();
  await expect(page.locator('#nt-duplicate-notice')).toBeVisible();
  await page.locator('#nt-machine').selectOption('other');
  await expect(page.locator('#nt-duplicate-notice')).toBeHidden();
  await expect(page.locator('#nt-project')).toHaveValue('/srv/elsewhere');
});

// ---- Late answers ----------------------------------------------------------------------------

function gate() {
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  return { held, release };
}
const submits = ['#init-go', '#clone-go', '#add-go'];

for (const [name, back] of [['to another machine', false], ['away and back', true]]) {
  test(`a clone answered after a switch ${name} is discarded`, async ({ page }) => {
    await twoMachines(page);
    const { held, release } = gate();
    await page.route('**/api/projects/clone', async (route) => {
      await held;
      await route.fulfill({ json: { duplicate: true, reason: 'origin', project: BETA } });
    });
    await open(page, '?setup=clone');
    await page.locator('#clone-url').fill('acme/beta');
    await page.locator('#clone-go').click();
    for (const id of submits) await expect(page.locator(id)).toBeDisabled();
    await page.locator('#nt-machine').selectOption('other');
    await expect(page.locator('#nt-project')).toHaveValue('/srv/elsewhere');
    if (back) {
      await page.locator('#nt-machine').selectOption('hub');
      await expect(page.locator('#nt-project')).toHaveValue(ALPHA.path);
    }
    await expect(page.locator('#clone-go')).toBeDisabled();
    release();
    // The buttons come back only once the late answer has been handled.
    for (const id of submits) await expect(page.locator(id)).toBeEnabled();
    await expect(page.locator('#nt-duplicate-notice')).toBeHidden();
    await expect(page.locator('#clone-error')).toBeHidden();
    await expect(page.locator('#nt-project')).toHaveValue(back ? ALPHA.path : '/srv/elsewhere');
  });
}

test('an error answered after a machine switch is not shown', async ({ page }) => {
  await twoMachines(page);
  const { held, release } = gate();
  await page.route('**/api/projects/init', async (route) => {
    await held;
    await route.fulfill({ status: 409, json: { error: 'already has files' } });
  });
  await open(page, '?setup=new');
  await page.locator('#init-path').fill('~/code/x');
  await page.locator('#init-go').click();
  await expect(page.locator('#init-go')).toBeDisabled();
  await page.locator('#nt-machine').selectOption('other');
  release();
  await expect(page.locator('#init-go')).toBeEnabled();
  await expect(page.locator('#init-error')).toBeHidden();
});

test('a switch during the reload after a clone leaves the new machine alone', async ({ page }) => {
  const reload = gate();
  const seen = gate();
  let hold = false;
  await page.route('**/api/new-thread?machine=*', async (route) => {
    const machine = new URL(route.request().url()).searchParams.get('machine');
    const mine = hold && machine === 'hub';
    if (mine) { seen.release(); await reload.held; }
    const found = machine === 'hub' ? [ALPHA, BETA] : [{ name: 'elsewhere', path: '/srv/elsewhere' }];
    await route.fulfill({ json: { machine, machines: ['hub', 'other'], default_folder: '~/code', saved: [], found, previous: [] } });
  });
  await page.route('**/api/projects/clone', (route) => route.fulfill({ status: 201, json: { duplicate: false, project: BETA } }));
  await open(page, '?setup=clone');
  hold = true;
  await page.locator('#clone-url').fill('acme/beta');
  await page.locator('#clone-go').click();
  await seen.held;
  await page.locator('#nt-machine').selectOption('other');
  await expect(page.locator('#nt-project')).toHaveValue('/srv/elsewhere');
  reload.release();
  await expect(page.locator('#clone-go')).toBeEnabled();
  await expect(page.locator('#nt-machine')).toHaveValue('other');
  await expect(page.locator('#nt-project')).toHaveValue('/srv/elsewhere');
  await expect(page.locator('#clone-url')).toHaveValue('acme/beta');
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'true');
});

// ---- The picker and the links in -------------------------------------------------------------

test('found projects sharing a name are told apart by their folder', async ({ page }) => {
  ctx.machine.projects = { found: [
    { name: 'api', path: '/home/fake/code/work/api' }, { name: 'api', path: '/home/fake/code/home/api' }, ALPHA,
  ] };
  await open(page);
  await expect(page.locator('#nt-project option')).toHaveText(['work/api', 'home/api', 'alpha']);
});

test('a machine the hub does not know falls back to its own', async ({ page }) => {
  await open(page, '?setup=new&machine=gone');
  await expect(page.locator('#nt-machine')).toHaveValue('hub');
  await expect(page.locator('#nt-project')).toHaveValue(ALPHA.path);
});

test('Projects links to the New project tab, naming the selected machine', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/projects`);
  const link = page.getByRole('link', { name: 'New project / Clone' });
  await expect(link).toHaveAttribute('href', '/wheelchair/app/new?setup=new');
  await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(ALPHA.path)}`);
  await expect(link).toHaveAttribute('href', '/wheelchair/app/new?setup=new&machine=hub');
  await link.click();
  await expect(page).toHaveURL(/\/app\/new\?setup=new&machine=hub$/);
  await expect(page.locator('#nt-machine')).toHaveValue('hub');
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#tab-new')).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('#init-path')).toBeVisible();
});

// ---- Layout ----------------------------------------------------------------------------------

for (const [width, height] of [[1280, 800], [390, 844]]) {
  test(`every state stays inside ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const long = '/home/fake/code/' + 'a-very-long-folder-name-'.repeat(5);
    const project = { name: 'long', path: long };
    ctx.machine.projectSetupReplies.browse = { root: long, path: long, parent: '/home/fake/code', dirs: [{ name: 'b'.repeat(120), path: long + '/b', is_git: true }] };
    ctx.machine.projectSetupReplies.clone = dup(project, 'origin');
    ctx.machine.projectSetupReplies.init = { status: 409, body: { error: long + ' already has files.' } };
    ctx.machine.projects = { found: [ALPHA, project] };
    await open(page, '?setup=new');
    await page.locator('#panel-new .browse-btn').click();
    await expect(page.locator('#fb-list li')).toHaveCount(1);
    await noSideScroll(page);
    const card = await page.locator('.setup').boundingBox();
    const inner = await page.locator('#folder-browser').boundingBox();
    expect(inner.x).toBeGreaterThanOrEqual(card.x);
    expect(inner.x + inner.width).toBeLessThanOrEqual(card.x + card.width);
    await page.locator('#fb-use').click();
    await page.locator('#init-go').click();
    await expect(page.locator('#init-error')).toBeVisible();
    await noSideScroll(page);
    // Full-width action on a phone, its own width on a desktop.
    const action = await page.locator('#init-go').boundingBox();
    if (width < 900) expect(action.width).toBeGreaterThan(card.width - 40);
    else expect(action.width).toBeLessThan(card.width / 2);
    await page.locator('#tab-clone').click();
    await page.locator('#clone-url').fill('acme/' + 'r'.repeat(90));
    await noSideScroll(page);
    await page.locator('#clone-go').click();
    await expect(page.locator('#nt-duplicate-notice')).toBeVisible();
    await noSideScroll(page);
    await page.locator('#tab-saved').click();
    await noSideScroll(page);
    await page.goto(`${ctx.server.url}/app/projects`);
    await expect(page.getByRole('link', { name: 'New project / Clone' })).toBeVisible();
    await noSideScroll(page);
  });
}
