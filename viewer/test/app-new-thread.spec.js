'use strict';

// The New thread screen at phone width (docs/plans/new-thread-screen, "The New thread screen"):
// one column, no sideways scroll, a thread started, a refusal shown with the fields kept, and a
// directory saved and removed. The hub and the fake machine service come from helpers/app.js.
const { test, expect } = require('@playwright/test');
const { api, close, setup } = require('./helpers/app.js');
const { signIn } = require('./helpers/app-threads-world');

test.use({ viewport: { width: 390, height: 844 } });

let ctx;
test.beforeAll(async () => { ctx = await setup({ allowReset: true }); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  ctx.machine.projects = { found: [{ name: 'alpha', path: '/home/fake/code/alpha' }] };
  await signIn(page, ctx);
  await api(ctx, '/settings/preferences', { method: 'PUT', body: { default_project_folder: '~/code' } });
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await close(ctx); });

const open = (page, query = '') => page.goto(`${ctx.server.url}/app/new${query}`);
// The saved directories live in the setup card's third tab.
async function openSaved(page) {
  if (await page.locator('#setup-body').isHidden()) await page.locator('#setup-toggle').click();
  await page.locator('#tab-saved').click();
}
async function noSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

test('one column, full-width controls, no sideways scroll', { tag: '@firefox' }, async ({ page }) => {
  await open(page);
  await expect(page.locator('#nt-project optgroup[label="In ~/code"] option')).toHaveText(['alpha']);
  await expect(page.locator('#nt-path')).toHaveText('/home/fake/code/alpha');
  await expect(page.locator('#nt-note')).toHaveText('Only git repositories in ~/code are listed.');
  // With a project to pick, the setup card starts folded.
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#add-name')).toBeHidden();
  await openSaved(page);
  const widths = await page.evaluate(() => ['nt-machine', 'nt-project', 'nt-message', 'nt-go', 'add-name', 'add-path', 'add-go']
    .map((id) => [id, document.getElementById(id).getBoundingClientRect().width]));
  for (const [id, width] of widths) expect(width, id).toBeGreaterThan(300);
  await noSideScroll(page);
});

test('start posts the picked project and opens the thread', async ({ page }) => {
  await open(page);
  await expect(page.locator('#nt-go')).toBeEnabled();
  await expect(page.locator('#nt-cli')).toHaveCount(0);
  await page.locator('#nt-message').fill('hello lead');
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/threads'));
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON()).toEqual({ project: '/home/fake/code/alpha', machine: 'hub', message: 'hello lead' });
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
});

test('attachments upload into the new thread and ride on its first message', async ({ page }) => {
  await open(page);
  await page.locator('#nt-message').fill('look at this\nsecond line');
  await page.locator('#attachment-input').setInputFiles([
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('one') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('two') },
  ]);
  await expect(page.locator('.attachment-chip')).toHaveCount(2);
  await noSideScroll(page);
  const created = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/threads'));
  const sent = page.waitForRequest((r) => r.method() === 'POST' && /\/api\/threads\/[0-9a-f]+\/messages$/.test(r.url()));
  await page.locator('#nt-go').click();
  expect((await created).postDataJSON()).toEqual({ project: '/home/fake/code/alpha', machine: 'hub', title: 'look at this\nsecond line' });
  expect((await sent).postDataJSON().text).toMatch(/^look at this\nsecond line\n\n\[attached: .*first\.txt\]\n\[attached: .*second\.txt\]$/);
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
  expect(ctx.machine.calls.filter((c) => c.path === '/v1/uploads')).toHaveLength(2);
});

test('a failed upload keeps Start off and links to the thread', async ({ page }) => {
  await open(page);
  // Hold the create until the project has been changed under it.
  let release; const held = new Promise((r) => { release = r; });
  await page.route('**/api/threads', async (route) => { await held; await route.continue(); });
  await page.locator('#attachment-input').setInputFiles({ name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('one') });
  await page.route('**/uploads?name=first.txt', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ detail: 'nope' }) }));
  await page.locator('#nt-go').click();
  await page.locator('#nt-project').selectOption({ index: 0 });
  await expect(page.locator('#nt-go')).toBeDisabled();
  release();
  await expect(page.locator('#form-error')).toContainText('The thread started, but the first message was not sent (could not upload first.txt: nope)');
  await expect(page.locator('#form-error a')).toHaveAttribute('href', /\/app\/thread\?id=[0-9a-f]+/);
  await expect(page.locator('#nt-go')).toBeDisabled();
  // Neither another project nor a saved directory brings Start back or drops the link.
  await openSaved(page);
  await page.locator('#add-name').fill('beta'); await page.locator('#add-path').fill('/home/fake/code/alpha');
  await page.locator('#add-go').click();
  await expect(page.locator('#saved-list li')).toHaveCount(1);
  await page.locator('#nt-project').selectOption({ index: 0 });
  await expect(page.locator('#nt-go')).toBeDisabled();
  await expect(page.locator('#form-error a')).toHaveAttribute('href', /\/app\/thread\?id=[0-9a-f]+/);
});

test('a refusal shows on the screen and keeps the fields', async ({ page }) => {
  ctx.machine.projects = { bad: { '/home/fake/code/alpha': 'is not a git repository' } };
  await open(page);
  await page.locator('#nt-message').fill('keep me');
  await page.locator('#nt-go').click();
  await expect(page.locator('#form-error')).toContainText('is not a git repository');
  await expect(page).toHaveURL(/\/app\/new$/);
  await expect(page.locator('#nt-message')).toHaveValue('keep me');
  await expect(page.locator('#nt-project')).toHaveValue('/home/fake/code/alpha');
  await expect(page.locator('#nt-go')).toBeEnabled();
  await noSideScroll(page);
});

test('save a directory, pick it, then remove it', async ({ page }) => {
  await open(page, '?setup=saved');
  await expect(page.locator('#saved-empty')).toBeVisible();
  await page.locator('#add-name').fill('scratch');
  await page.locator('#add-path').fill('~/scratch');
  await page.locator('#add-go').click();
  await expect(page.locator('#saved-list li[data-name="scratch"]')).toContainText('/home/fake/scratch');
  await expect(page.locator('#nt-project optgroup[label="Saved"] option')).toHaveText(['scratch']);
  await expect(page.locator('#nt-project')).toHaveValue('/home/fake/scratch');
  await expect(page.locator('#nt-path')).toHaveText('/home/fake/scratch');
  // A saved folder folds the setup card, as Init and Clone do.
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#add-name')).toBeHidden();
  await noSideScroll(page);
  await openSaved(page);
  // A refused save shows beside the row and keeps what was typed.
  ctx.machine.projects = { bad: { '/home/fake/nope': 'is not a git repository' } };
  await page.locator('#add-name').fill('nope');
  await page.locator('#add-path').fill('~/nope');
  await page.locator('#add-go').click();
  await expect(page.locator('#add-error')).toBeVisible();
  await expect(page.locator('#add-name')).toHaveValue('nope');
  await expect(page.locator('#add-error')).toContainText('is not a git repository');
  await page.locator('#saved-list li[data-name="scratch"] button').click();
  await expect(page.locator('#saved-list li')).toHaveCount(0);
  await expect(page.locator('#nt-project optgroup[label="Saved"]')).toHaveCount(0);
  await expect(page.locator('#nt-project')).toHaveValue('/home/fake/code/alpha');
});

test('saving a second copy selects the existing project and saves nothing', async ({ page }) => {
  ctx.machine.projects = { found: [{ name: 'alpha', path: '/home/fake/code/alpha' }, { name: 'beta', path: '/home/fake/code/beta' }] };
  ctx.machine.projectSetupReplies['check-duplicate'] = { duplicate: true, reason: 'origin', project: { name: 'beta', path: '/home/fake/code/beta' } };
  await open(page);
  await expect(page.locator('#nt-project')).toHaveValue('/home/fake/code/alpha');
  await page.locator('#nt-message').fill('keep me');
  await openSaved(page);
  await page.locator('#add-name').fill('copy');
  await page.locator('#add-path').fill('~/copy');
  await page.locator('#add-go').click();
  await expect(page.locator('#nt-duplicate-notice')).toBeVisible();
  await expect(page.locator('#nt-duplicate-path')).toHaveText('/home/fake/code/beta');
  await expect(page.locator('#nt-project')).toHaveValue('/home/fake/code/beta');
  await expect(page.locator('#nt-message')).toHaveValue('keep me');
  await expect(page.locator('#saved-list li')).toHaveCount(0);
  await expect(page.locator('#add-path')).toBeVisible();
  await noSideScroll(page);
});

test('an empty list disables Start and opens the setup card', async ({ page }) => {
  ctx.machine.projects = { found: [] };
  await open(page);
  await expect(page.locator('#setup-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#init-path')).toBeVisible();
  await expect(page.locator('#nt-empty')).toBeVisible();
  await expect(page.locator('#nt-go')).toBeDisabled();
});

test('no default folder: a line linking to Settings', async ({ page }) => {
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
    method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default_project_folder: '' }),
  }));
  await open(page);
  await expect(page.locator('#nt-no-folder a')).toHaveAttribute('href', '/wheelchair/app/settings#threads');
  await expect(page.locator('#nt-note')).toBeHidden();
});

// A /new-thread answer for the page, built by hand so a second machine needs no second service.
const answer = (machine, extra = {}) => ({
  machine, machines: ['hub', 'other'], default_folder: '~/code', found: [], previous: [], saved: [], ...extra,
});

test('switching machine disables Start and empties the project list until the answer lands', async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/new-thread?machine=*', async (route) => {
    const machine = new URL(route.request().url()).searchParams.get('machine');
    if (machine === 'other') await gate;
    await route.fulfill({ json: answer(machine, { found: [{ name: machine + '-repo', path: '/srv/' + machine + '-repo' }] }) });
  });
  await open(page);
  await expect(page.locator('#nt-project option')).toHaveText(['hub-repo']);
  await expect(page.locator('#nt-go')).toBeEnabled();
  await page.locator('#nt-machine').selectOption('other');
  await expect(page.locator('#nt-go')).toBeDisabled();
  await expect(page.locator('#nt-project')).toBeDisabled();
  await expect(page.locator('#nt-project option')).toHaveCount(0);
  release();
  await expect(page.locator('#nt-project option')).toHaveText(['other-repo']);
  await expect(page.locator('#nt-go')).toBeEnabled();
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/threads'));
  await page.route('**/api/threads', (route) => route.fulfill({ status: 500, json: { error: 'stop' } }));
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON()).toMatchObject({ machine: 'other', project: '/srv/other-repo' });
});

test('switching machine empties the saved list until the answer lands', async ({ page }) => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/new-thread?machine=*', async (route) => {
    const machine = new URL(route.request().url()).searchParams.get('machine');
    if (machine === 'other') await gate;
    const saved = [{ name: machine + '-dir', path: '/srv/' + machine + '-dir', machine }];
    await route.fulfill({ json: answer(machine, { saved, found: [{ name: machine + '-repo', path: '/srv/' + machine + '-repo' }] }) });
  });
  await open(page);
  await expect(page.locator('#saved-list li')).toHaveCount(1);
  await expect(page.locator('#saved-list li[data-name="hub-dir"]')).toHaveCount(1);
  await page.locator('#nt-machine').selectOption('other');
  await expect(page.locator('#saved-list li')).toHaveCount(0);
  release();
  await expect(page.locator('#saved-list li[data-name="other-dir"]')).toHaveCount(1);
  await expect(page.locator('#saved-list li')).toHaveCount(1);
});

test('two saved entries with one path give one option', async ({ page }) => {
  await page.route('**/api/new-thread?machine=*', (route) => route.fulfill({ json: answer('hub', {
    saved: [{ name: 'a', path: '/srv/same', machine: 'hub' }, { name: 'b', path: '/srv/same', machine: 'hub' }],
  }) }));
  await open(page);
  await expect(page.locator('#nt-project option[value="/srv/same"]')).toHaveCount(1);
  await expect(page.locator('#nt-project option')).toHaveCount(1);
  await expect(page.locator('#saved-list li')).toHaveCount(2);
});

test('a failed Remove shows inside that entry; an Add refusal shows under the Add row', async ({ page }) => {
  await page.route('**/api/new-thread?machine=*', (route) => route.fulfill({ json: answer('hub', {
    saved: [{ name: 'a', path: '/srv/a', machine: 'hub' }, { name: 'b', path: '/srv/b', machine: 'hub' }],
  }) }));
  await page.route('**/api/settings/saved-dirs/a?*', (route) => route.fulfill({ status: 500, json: { error: 'disk full' } }));
  await open(page, '?setup=saved');
  await page.locator('#saved-list li[data-name="a"] button').click();
  await expect(page.locator('#saved-list li[data-name="a"] [role="alert"]')).toHaveText('Could not remove a: disk full');
  await expect(page.locator('#saved-list li[data-name="b"] [role="alert"]')).toHaveCount(0);
  await page.route('**/api/settings/saved-dirs', (route) => route.fulfill({ status: 400, json: { error: "name can't be . or .." } }));
  await page.locator('#add-name').fill('..');
  await page.locator('#add-path').fill('/srv/x');
  await page.locator('#add-go').click();
  await expect(page.locator('#add-error')).toHaveText("name can't be . or ..");
  await expect(page.locator('#saved-list .row-error')).toHaveCount(0);
});

test('a Save refresh that lands after a machine switch does not take the screen back', async ({ page }) => {
  let hold = false;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let held;
  const heldSeen = new Promise((resolve) => { held = resolve; });
  await page.route('**/api/new-thread?machine=*', async (route) => {
    const machine = new URL(route.request().url()).searchParams.get('machine');
    if (machine === 'hub' && hold) { held(); await gate; }
    const saved = machine === 'hub' && hold ? [{ name: 'mine', path: '/srv/saved', machine }] : [];
    await route.fulfill({ json: answer(machine, { saved, found: [{ name: machine + '-repo', path: '/srv/' + machine + '-repo' }] }) });
  });
  await page.route('**/api/settings/saved-dirs', (route) => route.fulfill({
    json: { saved: [{ name: 'mine', path: '/srv/saved', machine: 'hub' }] },
  }));
  await open(page);
  await expect(page.locator('#nt-project option')).toHaveText(['hub-repo']);
  hold = true;
  await openSaved(page);
  await page.locator('#add-name').fill('mine');
  await page.locator('#add-path').fill('/srv/saved');
  await page.locator('#add-go').click();
  await heldSeen;
  await page.locator('#nt-machine').selectOption('other');
  await expect(page.locator('#nt-project option')).toHaveText(['other-repo']);
  release();
  await page.waitForTimeout(300);
  await expect(page.locator('#nt-machine')).toHaveValue('other');
  await expect(page.locator('#nt-project')).toHaveValue('/srv/other-repo');
  await expect(page.locator('#nt-go')).toBeEnabled();
  await expect(page.locator('#saved-list li')).toHaveCount(0);
});

const file = (name) => ({ name, mimeType: 'text/plain', buffer: Buffer.from(name) });
const stubRequests = (page) => {
  const requests = [];
  page.on('request', (r) => {
    if (r.method() === 'POST' && (/\/uploads\?/.test(r.url()) || /\/stub-attachments$/.test(r.url())))
      requests.push({ url: r.url(), body: r.postDataJSON && (/stub-attachments$/.test(r.url()) ? r.postDataJSON() : null) });
  });
  return requests;
};

test('save availability follows text and attachments', async ({ page }) => {
  await open(page);
  await expect(page.locator('#nt-go')).toBeEnabled();
  await expect(page.locator('#nt-save')).toBeDisabled();
  await page.locator('#nt-message').fill(' idea ');
  await expect(page.locator('#nt-save')).toBeEnabled();
  await page.locator('#nt-message').fill('   ');
  await expect(page.locator('#nt-save')).toBeDisabled();
  await page.locator('#attachment-input').setInputFiles(file('idea.txt'));
  await expect(page.locator('#nt-save')).toBeEnabled();
  await page.getByRole('button', { name: 'Remove idea.txt' }).click();
  await expect(page.locator('#nt-save')).toBeDisabled();
});

test('saves a message without starting a lead', async ({ page }) => {
  await open(page);
  await page.locator('#nt-message').fill('  A saved idea  ');
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/threads'));
  await page.locator('#nt-save').click();
  const response = await created;
  expect(response.request().postDataJSON()).toEqual({ project: '/home/fake/code/alpha', machine: 'hub', stub: true, message: 'A saved idea' });
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
  const id = new URL(page.url()).searchParams.get('id');
  await expect(page.locator('#stub-open')).toContainText('A saved idea');
  await expect(page.getByRole('button', { name: 'Open and start' })).toBeVisible();
  await expect(page.locator('#stub-open')).not.toContainText(/From |Builds on |waiting|merged/);
  const thread = await page.evaluate(async (id) => (await (await fetch('/wheelchair/api/threads/' + id + '/chat')).json()), id);
  expect((thread.thread || thread).sessions).toEqual([]);
  await page.getByRole('button', { name: 'Open and start' }).click();
  await expect(page.locator('#stub-open')).toBeHidden();
});

test('files-only save records each path before the next upload and finishes', async ({ page }) => {
  await open(page);
  const requests = stubRequests(page);
  await page.locator('#attachment-input').setInputFiles([file('first.txt'), file('second.txt')]);
  const created = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith('/api/threads'));
  await page.locator('#nt-save').click();
  const response = await created;
  expect(response.request().postDataJSON()).toEqual({ project: '/home/fake/code/alpha', machine: 'hub', stub: true, message: '', files: 2, title: 'first.txt' });
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
  const id = new URL(page.url()).searchParams.get('id');
  expect(requests.map((r) => r.url.includes('/uploads?') ? new URL(r.url).searchParams.get('name') : r.body)).toEqual([
    'first.txt', { paths: [expect.stringMatching(/first\.txt$/)] }, 'second.txt', { paths: [expect.stringMatching(/second\.txt$/)] }, { paths: [], done: true },
  ]);
  await expect(page.locator('#stub-open')).toContainText('first.txt');
  const thread = await page.evaluate(async (id) => (await (await fetch('/wheelchair/api/threads/' + id + '/chat')).json()), id);
  expect((thread.thread || thread).title).toBe('first.txt');
});

test('one attachment is recorded and confirmed before navigation', async ({ page }) => {
  await open(page);
  const requests = stubRequests(page);
  await page.locator('#nt-message').fill('one file');
  await page.locator('#attachment-input').setInputFiles(file('only.txt'));
  await page.locator('#nt-save').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
  expect(requests.map((r) => r.url.includes('/uploads?') ? 'upload' : r.body)).toEqual([
    'upload', { paths: [expect.stringMatching(/only\.txt$/)] }, { paths: [], done: true },
  ]);
  await expect(page.locator('#stub-open')).toContainText('only.txt');
});

test('failed second upload leaves the first path and warns on the stub', async ({ page }) => {
  await open(page);
  const requests = stubRequests(page);
  await page.locator('#attachment-input').setInputFiles([file('first.txt'), file('second.txt')]);
  await page.route('**/uploads?name=second.txt', (route) => route.fulfill({ status: 409, json: { detail: 'nope' } }));
  await page.locator('#nt-save').click();
  await expect(page.locator('#form-error')).toContainText('The stub was saved, but not all files were added (could not upload second.txt: nope). Attach them after opening it:');
  await expect(page.locator('#nt-go')).toBeDisabled();
  await expect(page.locator('#nt-save')).toBeDisabled();
  expect(requests.filter((r) => r.body)).toEqual([{ url: expect.any(String), body: { paths: [expect.stringMatching(/first\.txt$/)] } }]);
  await page.locator('#form-error a').click();
  await expect(page.locator('#stub-open')).toContainText('[attached:');
  await expect(page.locator('#stub-open')).toContainText('first.txt');
  await expect(page.locator('#stub-open')).toContainText('This was still saving its attached files when the save stopped; some may be missing. You can attach them after opening it.');
  await expect(page.getByRole('button', { name: 'Open and start' })).toBeVisible();
});

test('a failed final confirmation reports that files were saved', async ({ page }) => {
  await open(page);
  await page.locator('#attachment-input').setInputFiles(file('first.txt'));
  const requests = stubRequests(page);
  await page.route('**/stub-attachments', (route) => {
    if (route.request().postDataJSON().done) return route.fulfill({ status: 500, json: { error: 'nope' } });
    return route.continue();
  });
  await page.locator('#nt-save').click();
  await expect(page.locator('#form-error')).toContainText('The stub was saved with its files, but the app did not confirm it finished:');
  await expect(page.locator('#form-error a')).toHaveText('Open the thread');
  expect(requests.filter((r) => r.body).map((r) => r.body)).toEqual([{ paths: [expect.stringMatching(/first\.txt$/)] }, { paths: [], done: true }]);
  await expect(page.locator('#nt-go')).toBeDisabled();
  await expect(page.locator('#nt-save')).toBeDisabled();
});

test('failed stub creation restores both buttons', async ({ page }) => {
  await open(page);
  await page.locator('#nt-message').fill('idea');
  await page.route('**/api/threads', (route) => route.fulfill({ status: 500, json: { error: 'nope' } }));
  await page.locator('#nt-save').click();
  await expect(page.locator('#form-error')).toHaveText('Could not save the stub: nope');
  await expect(page.locator('#nt-go')).toBeEnabled();
  await expect(page.locator('#nt-save')).toBeEnabled();
});


test('verification settings link follows the selected project and uses Projects copy', async ({ page }) => {
  await open(page);
  const link = page.getByRole('link', { name: 'Project verification settings' });
  await expect(link).toHaveAttribute('href', '/wheelchair/app/projects?machine=hub&project=%2Fhome%2Ffake%2Fcode%2Falpha&tab=settings');
  await expect(page.getByText(/the thread gets a card on Projects/)).toBeVisible();
  await page.locator('#nt-project').evaluate(el => { el.replaceChildren(); el.dispatchEvent(new Event('change')); });
  await expect(link).toHaveAttribute('href', '/wheelchair/app/projects');
});

async function createBoardGroup(page, name) {
  return page.evaluate(async (name) => {
    const r = await fetch('/wheelchair/api/boards/groups', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: 'hub', project: '/home/fake/code/alpha', name }) });
    return (await r.json()).group;
  }, name);
}

test('group picker shows board groups and hides for an empty board', async ({ page }) => {
  const group = await createBoardGroup(page, 'Topic');
  ctx.machine.projects.found.push({ name: 'beta', path: '/home/fake/code/beta' });
  await open(page);
  await expect(page.locator('#new-group')).toBeVisible();
  await expect(page.locator('#new-group')).toHaveValue('auto');
  await expect(page.locator('#new-group option')).toHaveText(['Auto (let lead pick)', 'Topic', 'Ungrouped']);
  await expect(page.locator('#new-group option').nth(1)).toHaveAttribute('value', group.id);
  await page.locator('#nt-project').selectOption('/home/fake/code/beta');
  await expect(page.locator('#new-group')).toBeHidden();
});

test('changing selections clears groups and ignores a delayed board', async ({ page }) => {
  let release, seen;
  const gate = new Promise(r => { release = r; });
  const requested = new Promise(r => { seen = r; });
  await page.route('**/api/new-thread?machine=*', route => {
    const machine = new URL(route.request().url()).searchParams.get('machine');
    return route.fulfill({ json: answer(machine, { found: [{ name: 'a', path: '/a' }, { name: 'b', path: '/b' }] }) });
  });
  await page.route('**/api/boards?*', async route => {
    const u = new URL(route.request().url());
    if (u.searchParams.get('project') === '/b' && u.searchParams.get('machine') === 'hub') { seen(); await gate; }
    await route.fulfill({ json: { groups: [{ id: u.searchParams.get('project'), name: u.searchParams.get('machine') }] } });
  });
  await open(page);
  await expect(page.locator('#new-group')).toBeVisible();
  await page.locator('#new-group').selectOption('/a');
  await page.locator('#nt-project').selectOption('/b');
  await requested;
  await expect(page.locator('#new-group')).toBeHidden();
  await expect(page.locator('#new-group')).toHaveValue('auto');
  await page.locator('#nt-machine').selectOption('other');
  await expect(page.locator('#new-group option')).toHaveText(['Auto (let lead pick)', 'other', 'Ungrouped']);
  release();
  await expect(page.locator('#new-group option')).toHaveText(['Auto (let lead pick)', 'other', 'Ungrouped']);
});

for (const save of [false, true]) {
  for (const choice of ['auto', 'named', 'none']) {
    test(`${save ? 'Save for later' : 'Start'} records ${choice} group choice`, async ({ page }) => {
      const group = await createBoardGroup(page, 'Topic');
      await open(page);
      await expect(page.locator('#new-group')).toBeVisible();
      if (choice !== 'auto') await page.locator('#new-group').selectOption(choice === 'named' ? group.id : 'none');
      await page.locator('#nt-message').fill('A request');
      const created = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith('/api/threads'));
      await page.locator(save ? '#nt-save' : '#nt-go').click();
      const response = await created;
      const body = response.request().postDataJSON();
      if (choice === 'auto') expect(body).not.toHaveProperty('group');
      else expect(body.group).toBe(choice === 'named' ? group.id : 'none');
      expect(response.ok()).toBeTruthy();
      await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
      const id = new URL(page.url()).searchParams.get('id');
      const board = await page.evaluate(async () => (await fetch('/wheelchair/api/boards?machine=hub&project=%2Fhome%2Ffake%2Fcode%2Falpha')).json());
      const item = board.items.find(i => i.id === id);
      expect(item.group).toBe(choice === 'named' ? group.id : null);
      expect(item.group_explicit).toBe(choice !== 'auto');
    });
  }
}

// ---- Start from: the branch picker ----------------------------------------------------------

const ALPHA = '/home/fake/code/alpha';
const BRANCHES = ['main', 'dev', 'release', 'staging', 'testing', 'feature/search'];
// The machine's two branch answers (machine/lib/branches.js list and create).
function serveBranches({ branches = BRANCHES, create } = {}) {
  ctx.machine.branchAnswer = (route, input) => (route === '/v1/branches'
    ? { status: 200, body: { default: 'main', branches: [...branches] } }
    : { status: 200, body: create(input) });
}
const saveSetting = (branch) => api(ctx, '/settings/project-base-branch', { method: 'PUT', body: { project: ALPHA, branch } });
const startFrom = (page) => page.getByRole('button', { name: /^Start from/ });
const found = (page) => page.getByRole('combobox', { name: 'Find a branch' });
const branchOptions = (page) => page.getByRole('listbox', { name: 'Branches' }).getByRole('option');
// The picker takes the setting from GET /branches alone; this records any read of the settings.
function settingsReads(page) {
  const reads = [];
  page.on('request', (r) => { if (new URL(r.url()).pathname === '/wheelchair/api/settings') reads.push(r.url()); });
  return reads;
}
const posted = (page) => page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/threads'));
async function pickBranch(page, name) {
  await startFrom(page).click();
  await found(page).fill(name);
  await branchOptions(page).filter({ hasText: name }).click();
}

test('a branch found by search beyond the cut list is sent with Start', async ({ page }) => {
  serveBranches();
  await saveSetting('dev');
  await open(page);
  await expect(startFrom(page)).toContainText('Project default (dev)');
  await startFrom(page).click();
  await expect(branchOptions(page)).toHaveText(['Project default (dev)', 'main', 'release', 'staging', 'testing']);
  await expect(page.locator('.branch-count')).toHaveText('Showing 5 of 6 branches · Search to find more');
  // Only the selected row has a mark, and other names start where it does.
  await expect(page.locator('.branch-mark')).toHaveCount(1);
  await expect(startFrom(page).locator('svg.branch-chevron')).toHaveCount(1);
  const mark = await branchOptions(page).first().locator('svg.branch-check').boundingBox();
  const other = await branchOptions(page).nth(1).locator('.branch-name').boundingBox();
  expect(other.x).toBeCloseTo(mark.x, 0);
  await found(page).fill('search');
  await expect(branchOptions(page)).toHaveText(['feature/search']);
  await expect(page.locator('.branch-count')).toHaveText('1 result');
  await branchOptions(page).click();
  await expect(startFrom(page)).toContainText('feature/search');
  await page.locator('#nt-message').fill('hello lead');
  const request = posted(page);
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON()).toEqual({ project: ALPHA, machine: 'hub', message: 'hello lead', base_choice: { primary: 'feature/search' } });
});

test('Save for later carries the picked branch', async ({ page }) => {
  serveBranches();
  await open(page);
  await expect(startFrom(page)).toContainText('Repository default (main)');
  await pickBranch(page, 'release');
  await page.locator('#nt-message').fill('later');
  const request = posted(page);
  await page.locator('#nt-save').click();
  expect((await request).postDataJSON()).toEqual({ project: ALPHA, machine: 'hub', stub: true, message: 'later', base_choice: { primary: 'release' } });
});

test('opening the picker without picking sends no choice', async ({ page }) => {
  serveBranches();
  await saveSetting('dev');
  await open(page);
  await expect(startFrom(page)).toContainText('Project default (dev)');
  await startFrom(page).click();
  await expect(found(page)).toBeFocused();
  await page.getByRole('heading', { name: 'New thread' }).click();
  await expect(found(page)).toBeHidden();
  await expect(startFrom(page)).not.toBeFocused();
  const request = posted(page);
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON()).toEqual({ project: ALPHA, machine: 'hub' });
});

test('a created branch is selected and sent', async ({ page }) => {
  const inputs = [];
  serveBranches({ create: (input) => { inputs.push(input); return { outcome: 'created', name: input.name, commit: 'a'.repeat(40) }; } });
  await open(page);
  await startFrom(page).click();
  await page.getByRole('button', { name: 'Create a branch…' }).click();
  await expect(page.getByLabel('Create from')).toHaveValue('main');
  await expect(page.getByLabel('Create from').locator('option').first()).toHaveText('Repository default (main)');
  await page.getByLabel('Create from').selectOption('dev');
  await page.getByLabel('Branch name').fill('next');
  // Enter creates the branch; it must not submit the New thread form around it.
  await page.getByLabel('Branch name').press('Enter');
  await expect(startFrom(page)).toHaveText('next');
  await expect(startFrom(page)).toBeFocused();
  await expect(page).toHaveURL(/\/app\/new$/);
  expect(inputs).toEqual([{ project: ALPHA, name: 'next', from: 'dev' }]);
  const request = posted(page);
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON()).toMatchObject({ base_choice: { primary: 'next' } });
});

test('a branch that already exists can be used', async ({ page }) => {
  // Made on GitHub after the list was read.
  serveBranches({ create: (input) => ({ outcome: 'refused', code: 'exists', message: `${input.name} already exists.` }) });
  await open(page);
  await startFrom(page).click();
  await page.getByRole('button', { name: 'Create a branch…' }).click();
  await page.getByLabel('Branch name').fill('hotfix');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.locator('.branch-error')).toContainText('hotfix already exists.');
  await page.getByRole('button', { name: 'Use it' }).click();
  await expect(startFrom(page)).toHaveText('hotfix');
});

test('a refused branch shows GitHub’s reason and selects nothing', async ({ page }) => {
  serveBranches({ create: () => ({ outcome: 'refused', code: 'rule', message: "GitHub's rules don't allow creating locked.", reason: 'remote: error: GH013: protected ref' }) });
  await open(page);
  await startFrom(page).click();
  await page.getByRole('button', { name: 'Create a branch…' }).click();
  await page.getByLabel('Branch name').fill('locked');
  await page.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.locator('.branch-error')).toContainText("GitHub's rules don't allow creating locked. remote: error: GH013: protected ref");
  await expect(page.getByRole('button', { name: 'Use it' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(startFrom(page)).toContainText('Repository default (main)');
});

test('changing project reads the choice again', async ({ page }) => {
  ctx.machine.projects = { found: [{ name: 'alpha', path: ALPHA }, { name: 'beta', path: '/home/fake/code/beta' }] };
  ctx.machine.branchAnswer = (route, input) => ({ status: 200, body: input.project === ALPHA
    ? { default: 'main', branches: [...BRANCHES] } : { default: 'trunk', branches: ['trunk', 'next'] } });
  await saveSetting('dev');
  await open(page);
  await expect(startFrom(page)).toContainText('Project default (dev)');
  await pickBranch(page, 'release');
  await page.locator('#nt-project').selectOption('/home/fake/code/beta');
  await expect(startFrom(page)).toHaveText('Repository default (trunk)');
  await page.locator('#nt-project').selectOption(ALPHA);
  await expect(startFrom(page)).toHaveText('Project default (dev)');
  const request = posted(page);
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON()).not.toHaveProperty('base_choice');
});

test('a multi-repository project has one field each and sends only the picked one', async ({ page }) => {
  const group = { id: 'suite', name: 'Product suite', machine: 'hub', primary: 'app', repos: [{ alias: 'app', path: '/srv/app' }, { alias: 'api', path: '/srv/api' }] };
  await page.route('**/api/new-thread?machine=*', (route) => route.fulfill({ json: answer('hub') }));
  await page.route('**/api/multi-repo-projects', (route) => route.fulfill({ json: { multi_repo_projects: [group] } }));
  await page.route('**/api/branches?*', (route) => route.fulfill({ json: {
    default: 'main', branches: ['main', 'dev', 'release'], setting: new URL(route.request().url()).searchParams.get('project') === '/srv/app' ? 'dev' : null,
  } }));
  await page.route('**/api/threads', (route) => route.fulfill({ status: 500, json: { error: 'stop' } }));
  await open(page);
  const app = page.getByRole('button', { name: /^Start from app/ });
  const other = page.getByRole('button', { name: /^Start from api/ });
  await expect(app).toHaveText('Project default (dev)');
  await expect(other).toHaveText('Repository default (main)');
  await expect(page.getByText('Choose where each repository starts and where its work will merge.')).toBeVisible();
  await other.click();
  await branchOptions(page).filter({ hasText: 'release' }).click();
  const request = posted(page);
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON().base_choice).toEqual({ api: 'release' });
});

test('the picker works by keyboard', async ({ page }) => {
  serveBranches();
  await saveSetting('dev');
  await open(page);
  await expect(startFrom(page)).toContainText('Project default (dev)');
  await startFrom(page).focus();
  await page.keyboard.press('Enter');
  await expect(found(page)).toBeFocused();
  await page.keyboard.type('stag');
  await expect(branchOptions(page)).toHaveText(['staging']);
  await page.keyboard.press('Enter');
  await expect(startFrom(page)).toHaveText('staging');
  await expect(startFrom(page)).toBeFocused();
  await expect(page).toHaveURL(/\/app\/new$/);
  // Reopened on the picked branch; one arrow down is the next one.
  await page.keyboard.press('Enter');
  await expect(found(page)).toHaveAttribute('aria-activedescendant', /-option-1$/);
  await page.keyboard.press('ArrowDown');
  await expect(found(page)).toHaveAttribute('aria-activedescendant', /-option-2$/);
  await page.keyboard.press('Enter');
  await expect(startFrom(page)).toHaveText('main');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Escape');
  await expect(found(page)).toBeHidden();
  await expect(startFrom(page)).toBeFocused();
  await expect(startFrom(page)).toHaveText('main');
});

test('long branch names do not scroll the phone screen sideways', async ({ page }) => {
  const long = 'feature/' + 'x'.repeat(120);
  serveBranches({ branches: ['main', long] });
  await saveSetting(long);
  await open(page);
  await expect(startFrom(page)).toContainText(long);
  await startFrom(page).click();
  await expect(branchOptions(page).first()).toContainText(long);
  await noSideScroll(page);
  await page.getByRole('button', { name: 'Create a branch…' }).click();
  await noSideScroll(page);
});

test('an unreadable list keeps the default usable and Try again loads it', async ({ page }) => {
  ctx.machine.branchAnswer = () => ({ status: 502, body: { error: 'ls-remote failed' } });
  await saveSetting('dev');
  const reads = settingsReads(page);
  await open(page);
  await expect(page.getByText('Other branches couldn’t be loaded. The branch will be checked when you start.')).toBeVisible();
  await expect(startFrom(page)).toHaveText('Project default (dev)');
  expect(reads).toEqual([]);
  await expect(page.locator('#nt-go')).toBeEnabled();
  serveBranches();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeHidden();
  await startFrom(page).click();
  await expect(branchOptions(page)).toContainText(['Project default (dev)', 'main']);
});

test('Start works while the list is unreadable', async ({ page }) => {
  ctx.machine.branchAnswer = () => ({ status: 502, body: { error: 'ls-remote failed' } });
  await saveSetting('dev');
  const reads = settingsReads(page);
  await open(page);
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  await expect(startFrom(page)).toHaveText('Project default (dev)');
  expect(reads).toEqual([]);
  const request = posted(page);
  await page.locator('#nt-go').click();
  expect((await request).postDataJSON()).toEqual({ project: ALPHA, machine: 'hub' });
  await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
});

test('a saved branch that is gone from GitHub is marked', async ({ page }) => {
  serveBranches();
  await saveSetting('old-dev');
  await open(page);
  await expect(startFrom(page)).toHaveText('Project default (old-dev) — no longer on GitHub');
  await startFrom(page).click();
  await expect(branchOptions(page).first()).toHaveText('Project default (old-dev) — no longer on GitHub');
});

test('failed first start keeps the message and accepts more input', async ({ page }) => {
  ctx.machine.startFailure = () => ({ status: 422, body: { error: 'program unavailable' } });
  await open(page);
  await page.locator('#nt-message').fill('first message');
  await page.locator('#nt-go').click();
  await expect(page).toHaveURL(/\/app\/thread\?id=/);
  await expect(page.locator('#dead')).toContainText('Could not start the lead: program unavailable');
  await expect(page.getByText('Your message is saved and will be sent when a lead starts.')).toBeVisible();
  await expect(page.getByText('1 queued: waiting for the lead to start')).toBeVisible();
  if (process.env.T6_SCREENSHOTS) await page.screenshot({ path: require('node:path').join(process.env.T6_SCREENSHOTS, 'kept-message.png') });
  await expect(page.getByRole('button', { name: 'Restart lead' }).first()).toBeVisible();
  const input = page.locator('#msg');
  await input.fill('another message');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  const bubble = text => page.locator('#chat .bubble.human.pending', { hasText: text });
  await expect(bubble('another message')).toHaveCount(1);
  await expect(bubble('another message').locator('.tag')).toHaveText('queued');
  await page.locator('#attachment-input').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await input.fill('with attachment');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await expect(bubble('with attachment')).toHaveCount(1);
  await expect(bubble('with attachment').locator('.tag')).toHaveText('queued');
  await expect(page.locator('#chat .sent-attachments.pending', { hasText: 'note.txt' })).toHaveCount(1);
  await page.reload();
  for (const text of ['first message', 'another message', 'with attachment']) {
    await expect(bubble(text)).toHaveCount(1);
    await expect(bubble(text).locator('.tag')).toHaveText('queued');
  }
  await expect(page.locator('#chat .sent-attachments.pending', { hasText: 'note.txt' })).toHaveCount(1);
  const id = new URL(page.url()).searchParams.get('id');
  const lead = (await api(ctx, `/threads/${id}/chat`)).body.thread.sessions.find(s => s.role === 'lead');
  await page.goto(`${ctx.server.url}/app/agents?lead=${id}&agent=${lead.name}`);
  await expect(page.locator('.agents-side')).toContainText('program unavailable');
});
