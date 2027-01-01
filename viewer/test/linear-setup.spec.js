'use strict';
const { test, expect } = require('@playwright/test');
const fixtures = require('./helpers/linear-setup');
const { startServer } = require('./helpers/server');
const fs = require('node:fs/promises');
const path = require('node:path');
const { startMachine } = require('./helpers/app-machine');
const { signIn } = require('./helpers/app-threads-world');
const boards = require('../app/boards');
const settings = require('../app/settings');
let ctx, machine, server, baseJob, parking, active, snapshot, group;
const cleanups = [];
const project = fixtures.project;
const input = { machine: project.machine, project: project.project };
test.describe.configure({ mode: 'serial' });
test.beforeAll(async () => {
  machine = await startMachine();
  ctx = await fixtures.setup({ after: fn => cleanups.push(fn) }, { machine });
  ctx.fake.data.issues.push(fixtures.issue('second', 'team-a', 'open-a', 'person', 'person'));
  await settings.update(ctx.hub, value => { value.project_leads = 'on'; });
  group = (await boards.createGroup(ctx.hub, { ...project, name: 'Shipping' })).group;
  const invalid = (await boards.createGroup(ctx.hub, { ...project, name: 'Delivery 🚀' })).group;
  for (let n = 0; n < 8; n++) {
    const item = await fixtures.idea(ctx, `idea-${n}`, n === 7 ? { context: 'File\n\n[attached: /test/file]', stub_attachments: ['/test/file'] } : {});
    await boards.setThreadBoard(ctx.hub, item, { group: n === 6 ? invalid.id : group.id });
  }
  await fixtures.start(ctx);
  baseJob = structuredClone(await fixtures.job(ctx));
  await ctx.hub.close();
  const root = ctx.hub.stateDir;
  active = path.join(root, 'active'); parking = path.join(root, 'parking'); snapshot = path.join(root, 'snapshot');
  const entries = await fs.readdir(root); await fs.mkdir(active); await fs.mkdir(parking); await fs.mkdir(snapshot);
  for (const entry of entries) {
    await fs.cp(path.join(root, entry), path.join(active, entry), { recursive: true });
    await fs.cp(path.join(root, entry), path.join(snapshot, entry), { recursive: true });
  }
  ctx.hub.linearSetup.store.file = path.join(active, 'linear', 'setups.json');
  server = await startServer({ stateDir: root, allowReset: true, env: { WHEELCHAIR_LINEAR_TEST_URL: ctx.fake.url, WHEELCHAIR_LINEAR_TICK_MS: '600000' } });
});
test.afterAll(async () => { await server?.stop(); for (const cleanup of cleanups) await cleanup(); await machine?.stop(); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
async function seed(change = () => {}) {
  await server.reset({ stateDir: parking });
  await fs.copyFile(path.join(snapshot, 'linear', 'boards.json'), path.join(active, 'linear', 'boards.json'));
  ctx.hub.linearSetup.store.data = null;
  await fixtures.edit(ctx, () => { const job = structuredClone(baseJob), result = change(job); return { job: result === undefined ? job : result }; });
  await server.reset({ stateDir: active });
}
function ready(job) {
  job.state = 'ready'; job.wake.problem = null; job.rev = 2;
  for (const row of job.rows) Object.assign(row, { action: 'create', team_id: 'team-a', title_new: row.title, description: 'Original description', reason: 'A useful idea', rev: 2 });
}
function visual(job) {
  ready(job);
  for (const row of job.rows) {
    if (['idea-7', 'idea-6'].includes(row.item)) Object.assign(row, { action: 'link', issue: { id: 'first', identifier: 'ABC-first', title: 'Issue first', url: 'https://example.invalid/first' } });
    if (row.item === 'idea-4') Object.assign(row, { action: 'merge', into: 'idea-1' });
    if (row.item === 'idea-3') row.action = 'drop';
    if (['idea-2', 'idea-0'].includes(row.item)) row.action = 'leave';
  }
}
async function open(page) {
  await signIn(page, { server });
  await page.goto(`${server.url}/app/projects?machine=hub&project=%2Fproject&tab=settings#linear-setup`);
  await expect(page.locator('#linear-setup')).toBeVisible();
}
async function api(page, action, body) {
  return page.evaluate(async ({ action, body, input }) => {
    const result = await fetch('/wheelchair/api/linear-setup/' + action, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, ...body }) });
    return { status: result.status, body: await result.json() };
  }, { action, body, input });
}
async function read(page) { return page.evaluate(async input => (await (await fetch('/wheelchair/api/linear-setup?' + new URLSearchParams(input))).json()), input); }
async function pollSetup(page, ms = 10000) {
  const response = page.waitForResponse(res => res.url().includes('/linear-setup?'));
  await page.clock.runFor(ms);
  await response;
}
async function capture(page, name, width, height, focus) {
  if (!process.env.T7_CAPTURE) return;
  await page.setViewportSize({ width, height }); await page.evaluate(() => window.scrollTo(0, 0));
  if (focus) await page.locator(focus).scrollIntoViewIfNeeded();
  await page.screenshot({ path: path.join(process.env.T7_CAPTURE, name + '.png') });
  const measurements = await page.locator('#linear-setup').evaluate(root => [...root.querySelectorAll('h2,h3,p,section,button,input,select,.linear-setup-count,.linear-setup-controls,.linear-setup-row,.linear-setup-group-head')].filter(e => e.getBoundingClientRect().height).map(e => { const b = e.getBoundingClientRect(), s = getComputedStyle(e); return { tag: e.tagName, cls: e.className, text: e.textContent.trim().slice(0, 35), x: b.x, y: b.y, width: b.width, height: b.height, font: s.fontSize, padding: s.padding, margin: s.margin, gap: s.gap }; }));
  await fs.writeFile(path.join(process.env.T7_CAPTURE, name + '.json'), JSON.stringify(measurements, null, 2));
}

test('ready proposal renders real job groups, counts order, collapse and five-row cap', async ({ page }) => {
  await seed(ready); await page.clock.install(); await open(page);
  await expect(page.getByRole('heading', { name: 'Ready to approve' })).toBeVisible();
  await expect(page.locator('.linear-setup-meta')).toHaveText('Workspace · Alpha');
  const chips = await page.locator('.linear-setup-count').allTextContents();
  expect(chips).toEqual(['8 items', '8 create', '0 link', '0 merge', '0 drop', '0 leave']);
  await expect(page.locator('.linear-setup-row')).toHaveCount(5);
  await expect(page.getByRole('button', { name: 'Show all 8' })).toBeVisible();
  const toggle = page.locator('.linear-setup-group-toggle').first();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.linear-setup-rows')).toBeHidden();
  await pollSetup(page, 10000);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.linear-setup-rows')).toBeHidden();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.getByRole('button', { name: 'Show all 8' }).click();
  await expect(page.locator('.linear-setup-row')).toHaveCount(8);
  await page.getByLabel('Search board items').fill('idea-6');
  await expect(page.locator('.linear-setup-row')).toHaveCount(1);
  await expect(page.getByText('idea-6', { exact: true })).toBeVisible();
});

test('open editor and search preserve focus and caret across polls, setOpen and row conflict', async ({ page }) => {
  await seed(ready); await page.clock.install(); await open(page);
  await page.getByRole('button', { name: 'Show all 8' }).click();
  const search = page.getByLabel('Search board items');
  await search.click(); await search.fill('idea-');
  await search.evaluate(el => el.setSelectionRange(2, 2));
  await pollSetup(page, 10000); await pollSetup(page, 10000);
  expect(await search.evaluate(el => ({ active: document.activeElement === el, start: el.selectionStart, val: el.value }))).toEqual({ active: true, start: 2, val: 'idea-' });
  await search.fill('');

  const row = page.locator('.linear-setup-row').filter({ hasText: 'idea-0' });
  await row.getByRole('button', { name: 'Edit issue' }).click();
  await expect(row.getByRole('button', { name: 'Edit issue' })).toHaveCount(0);
  const title = row.getByLabel('Title'), desc = row.getByLabel('Description');
  await title.click(); await title.fill('My unsaved title');
  await title.evaluate(el => el.setSelectionRange(4, 4));
  await expect(page.getByRole('button', { name: 'Approve and start' })).toBeDisabled();
  await pollSetup(page, 10000); await pollSetup(page, 10000);
  expect(await title.evaluate(el => ({ active: document.activeElement === el, start: el.selectionStart, val: el.value }))).toEqual({ active: true, start: 4, val: 'My unsaved title' });

  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(row.getByRole('button', { name: 'Edit issue' })).toBeVisible();
  await row.getByRole('button', { name: 'Edit issue' }).click();
  await title.fill('My unsaved title');
  await desc.click(); await desc.fill('Custom description');
  await desc.evaluate(el => el.setSelectionRange(6, 6));
  await pollSetup(page, 10000);
  expect(await desc.evaluate(el => ({ active: document.activeElement === el, start: el.selectionStart, val: el.value }))).toEqual({ active: true, start: 6, val: 'Custom description' });

  const otherRow = page.locator('.linear-setup-row').filter({ hasText: 'idea-1' });
  await otherRow.getByRole('button', { name: 'Edit issue' }).click();
  await expect(otherRow.getByText('Finish or cancel the open edit first.')).toBeVisible();
  await expect(title).toHaveValue('My unsaved title');

  const current = await read(page), item = current.job.rows.find(value => value.item === 'idea-0');
  expect((await api(page, 'row', { id: current.job.id, item: item.item, row_rev: item.rev, action: 'leave' })).status).toBe(200);
  await pollSetup(page, 10000);
  await expect(title).toHaveValue('My unsaved title');
  await row.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(row.getByText('Your project lead changed this row. Check it and save again.')).toBeVisible();
  await expect(row.getByText('Latest version from your project lead')).toBeVisible();
  await expect(row.getByText('Action: leave')).toBeVisible();
  await expect(title).toHaveValue('My unsaved title');

  await row.getByLabel('Action for idea-0').selectOption('link');
  const issueSearch = row.getByLabel('Search Linear issues');
  await expect(issueSearch).toBeVisible();
  await issueSearch.click(); await issueSearch.fill('first');
  await issueSearch.evaluate(el => el.setSelectionRange(3, 3));
  await pollSetup(page, 10000);
  expect(await issueSearch.evaluate(el => ({ active: document.activeElement === el, start: el.selectionStart, val: el.value }))).toEqual({ active: true, start: 3, val: 'first' });
});

test('stale approval reloads, marks changed rows past first five and keeps scroll position', async ({ page }) => {
  await seed(ready); await page.setViewportSize({ width: 390, height: 700 }); await open(page);
  const approve = page.getByRole('button', { name: 'Approve and start' });
  const firstRow = page.locator('.linear-setup-row').first();
  await firstRow.getByRole('button', { name: 'Edit issue' }).click();
  await firstRow.getByLabel('Title').fill('Dirty edit');
  await expect(approve).toBeDisabled();
  await firstRow.getByRole('button', { name: 'Cancel' }).click();
  await expect(approve).toBeEnabled();

  const current = await read(page), item = current.job.rows.find(value => value.item === 'idea-0');
  expect((await api(page, 'row', { id: current.job.id, item: item.item, row_rev: item.rev, action: 'leave' })).status).toBe(200);
  await page.evaluate(() => window.scrollTo(0, 500)); const scroll = await page.evaluate(() => scrollY);
  expect(scroll).toBeGreaterThan(0);
  await approve.evaluate(element => element.click());
  await expect(page.locator('.linear-setup-approve').getByText('The proposal changed while you were looking. Check it and approve again.')).toBeVisible();
  await expect(page.locator('.linear-setup-approve').getByRole('button', { name: 'Dismiss' })).toBeVisible();
  await expect(page.locator('.linear-setup-approve').getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await expect(page.locator('.linear-setup-row').filter({ hasText: 'idea-0' }).locator('.linear-setup-warning')).toHaveText('Changed');
  expect(await page.evaluate(() => scrollY)).toBe(scroll);
  await expect(approve).toBeEnabled();

  await page.route('**/wheelchair/api/linear-setup/approve', route => route.fulfill({ status: 503, json: { detail: 'Linear is unavailable.' } }));
  await approve.click();
  await expect(page.locator('.linear-setup-approve').getByText('Linear is unavailable.')).toBeVisible();
  await expect(page.locator('.linear-setup-approve').getByRole('button', { name: 'Dismiss' })).toBeVisible();
  await expect(page.locator('.linear-setup-approve').getByRole('button', { name: 'Try again' })).toHaveCount(0);
  await firstRow.getByRole('button', { name: 'Edit issue' }).click();
  await firstRow.getByLabel('Title').fill('Unsaved while failed');
  await expect(approve).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
});

test('actions create, link, merge, drop and leave save to server including Change issue and Change item', async ({ page }) => {
  await seed(ready); await open(page); await page.getByRole('button', { name: 'Show all 8' }).click();
  const first = page.locator('.linear-setup-row').filter({ hasText: 'idea-0' });
  await first.getByLabel('Action for idea-0').selectOption('leave');
  await expect(page.locator('.linear-setup-group[data-action="leave"]').getByText('idea-0', { exact: true })).toBeVisible();
  expect((await read(page)).job.rows.find(r => r.item === 'idea-0').action).toBe('leave');

  await first.getByLabel('Action for idea-0').selectOption('create');
  await expect(first.getByLabel('Title')).toHaveValue('idea-0');
  await expect(first.getByLabel('Description')).toHaveValue('Idea text');
  await first.getByLabel('Title').fill('Saved create title');
  await first.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(first.getByLabel('Title')).toHaveCount(0);
  expect((await read(page)).job.rows.find(r => r.item === 'idea-0')).toMatchObject({ action: 'create', title_new: 'Saved create title' });

  await first.getByLabel('Action for idea-0').selectOption('link');
  await expect(first.getByRole('button', { name: 'ABC-first · Issue first' })).toBeVisible();
  await first.getByRole('button', { name: 'ABC-first · Issue first' }).click();
  await first.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(first.getByRole('button', { name: 'Change issue' })).toBeVisible();
  expect((await read(page)).job.rows.find(r => r.item === 'idea-0').issue.identifier).toBe('ABC-first');

  await first.getByRole('button', { name: 'Change issue' }).click();
  await expect(first.getByRole('button', { name: 'ABC-second · Issue second' })).toBeVisible();
  await first.getByRole('button', { name: 'ABC-second · Issue second' }).click();
  await first.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(first.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
  await expect(first).toContainText('ABC-second · Issue second');
  expect((await read(page)).job.rows.find(r => r.item === 'idea-0').issue.identifier).toBe('ABC-second');

  await first.getByLabel('Action for idea-0').selectOption('merge');
  await first.getByLabel('Board item').selectOption('idea-1');
  await first.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(first.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
  await expect(first.getByRole('button', { name: 'Change item' })).toBeVisible();
  expect((await read(page)).job.rows.find(r => r.item === 'idea-0')).toMatchObject({ action: 'merge', into: 'idea-1' });

  await first.getByRole('button', { name: 'Change item' }).click();
  await first.getByLabel('Board item').selectOption('idea-2');
  await first.getByRole('button', { name: 'Done', exact: true }).click();
  await expect(first.getByRole('button', { name: 'Done', exact: true })).toHaveCount(0);
  await expect(first).toContainText('Into: idea-2');
  await expect(first.getByRole('link', { name: 'idea-2' })).toHaveAttribute('href', '/wheelchair/app/thread?id=idea-2');
  expect((await read(page)).job.rows.find(r => r.item === 'idea-0')).toMatchObject({ action: 'merge', into: 'idea-2' });

  await first.getByLabel('Action for idea-0').selectOption('drop');
  await expect(first).toContainText('This idea will leave the board permanently.');
  expect((await read(page)).job.rows.find(r => r.item === 'idea-0').action).toBe('drop');
});

test('search reasons, issue identifiers, action filter and label and attachment warnings', async ({ page }) => {
  const length = ctx.fake.data.issues.length;
  ctx.fake.data.issues.push(...Array.from({ length: 251 }, (_, index) => fixtures.issue(`count-${index}`, 'team-a', 'open-a', 'person', 'person')));
  try {
    await seed(job => { ready(job); Object.assign(job.rows.find(row => row.item === 'idea-0'), { action: 'link', issue: { id: 'first', identifier: 'ABC-first', title: 'Issue first', url: 'javascript:alert(1)' }, reason: 'Unique matching reason' }); job.rows.find(row => row.item === 'idea-7').action = 'drop'; job.active_issues = 250; });
    await open(page);
    await expect(page.getByText(/past 250 active issues/)).toBeVisible();
    await expect(page.getByText('Its attachments will be deleted.')).toBeVisible();
    await page.getByLabel('Search board items').fill('matching reason'); await expect(page.getByText('idea-0', { exact: true })).toBeVisible();
    await page.getByLabel('Search board items').fill('ABC-first'); await expect(page.getByText('idea-0', { exact: true })).toBeVisible();
    await expect(page.locator('a[href^="javascript:"]')).toHaveCount(0);
    await page.getByLabel('Search board items').fill(''); await page.getByLabel('Filter actions').selectOption('drop');
    await expect(page.getByText('idea-7', { exact: true })).toBeVisible(); await expect(page.getByText('idea-0', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Change labels' }).click();
    const label = page.getByLabel('Shipping'); await expect(label).toBeChecked();
    await label.uncheck(); await expect(label).not.toBeChecked();
    expect((await read(page)).job.labels.find(l => l.name === 'Shipping').wanted).toBe(false);
    await label.check(); await expect(label).toBeChecked();
    expect((await read(page)).job.labels.find(l => l.name === 'Shipping').wanted).toBe(true);
  } finally { ctx.fake.data.issues.length = length; }
});

test('comparing and wake states use real wake where possible and saved states', async ({ page }) => {
  await seed(() => null); await open(page);
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'off' }) }));
  await page.reload();
  await expect(page.locator('#linear-setup').getByText('Project leads are off. Turn them on in Settings to compare your board.')).toBeVisible();
  await page.getByRole('button', { name: 'Start setup' }).click();
  await expect(page.locator('#linear-setup').getByText('Project leads are off. Turn them on in Settings to compare your board.')).toBeVisible();
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) }));

  for (const [problem, text] of [['stopped', 'Your project lead stopped before finishing.'], ['restarting', 'Restarting your project lead…'], [{ kind: 'restart-failed', reason: 'The lead could not restart.' }, 'The lead could not restart.']]) {
    await seed(job => { job.state = 'comparing'; job.wake.problem = problem; }); await open(page);
    await expect(page.locator('#linear-setup').getByText(text, { exact: true })).toBeVisible();
    if (problem === 'stopped' || problem?.kind === 'restart-failed') await expect(page.getByRole('button', { name: 'Restart lead and ask again' })).toBeVisible();
  }
  await seed(job => { job.state = 'comparing'; job.wake.problem = null; for (const row of job.rows.slice(0, 4)) row.action = 'leave'; }); await open(page);
  await expect(page.getByText('Comparing your board with Linear')).toBeVisible();
  await expect(page.locator('#linear-setup h2')).toHaveCSS('font-weight', '700');
  await capture(page, 'comparing-desktop', 1280, 800);
});

test('pause, edit a stopped row, real runner finish, View details across polls and scope-changed Start again', async ({ page }) => {
  await seed(job => { ready(job); job.state = 'running'; job.approved_at = '2026-01-01T00:00:00.000Z'; job.rows[0].result = { status: 'done', text: 'Created.', at: job.approved_at }; });
  await open(page); await expect(page.getByText('Moving your board to Linear')).toBeVisible();
  await expect(page.locator('.linear-setup-progress progress')).toHaveCSS('border-radius', '9px');
  await expect(page.locator('.linear-setup-progress progress')).toHaveCSS('background-color', 'color(srgb 0.202353 0.221961 0.257255)');
  await expect(page.locator('.linear-setup-progress hr').first()).toHaveCSS('border-top-color', 'rgb(58, 63, 72)');
  const barImage = (await page.locator('.linear-setup-progress progress').screenshot()).toString('base64');
  const trackPixel = await page.evaluate(async data => {
    const image = new Image(); image.src = 'data:image/png;base64,' + data; await image.decode();
    const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height;
    const context = canvas.getContext('2d'); context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(image.width - 5, Math.floor(image.height / 2), 1, 1).data);
  }, barImage);
  expect(trackPixel).toEqual([52, 57, 66, 255]);
  await capture(page, 'progress-desktop', 1280, 800); await capture(page, 'progress-phone', 390, 900);
  await page.getByRole('button', { name: 'Pause setup' }).click(); await expect(page.getByRole('button', { name: 'Resume setup' })).toBeVisible();
  await page.getByRole('button', { name: 'Resume setup' }).click(); await expect(page.getByRole('button', { name: 'Pause setup' })).toBeVisible();

  await seed(job => {
    ready(job);
    for (const row of job.rows) row.action = 'leave';
    Object.assign(job.rows[0], { action: 'create', team_id: 'team-a', title_new: 'idea-7', description: 'Desc', result: { status: 'refused', text: 'Linear refused this issue.', at: '2026-01-01T00:00:00.000Z' } });
    job.state = 'stopped'; job.approved_at = '2026-01-01T00:00:00.000Z'; job.reason = 'Linear refused this issue. Then resume.';
    job.labels = [{ category: group.id, name: 'Shipping', team_id: 'team-a', wanted: true, id: null, attempt: 0, result: null }];
  });
  await open(page); await expect(page.getByText('Setup stopped', { exact: true })).toBeVisible();
  await expect(page.locator('.linear-setup-stopped')).toHaveCSS('border-radius', '8px');
  await expect(page.locator('.linear-setup-stopped')).toHaveCSS('background-color', 'color(srgb 0.183765 0.152863 0.0927059)');
  await expect(page.locator('.linear-setup-stopped')).toHaveCSS('border-top-color', 'color(srgb 0.44 0.363333 0.208235)');
  await capture(page, 'stopped-desktop', 1280, 900); await capture(page, 'stopped-phone', 390, 1200);
  await page.getByRole('button', { name: 'Show all 7' }).click();
  await expect(page.getByText('Labels to create in Linear')).toBeVisible();
  const refused = page.locator('.linear-setup-row').filter({ hasText: 'idea-7' });
  await refused.getByLabel('Action for idea-7').selectOption('leave');
  await expect.poll(async () => (await read(page)).job.rows.find(r => r.item === 'idea-7').action).toBe('leave');
  await page.getByRole('button', { name: 'Change labels' }).click();
  await page.getByLabel('Shipping').uncheck();
  await page.getByRole('button', { name: 'Resume setup' }).click();
  await expect(page.getByText('✓ Board moved to Linear')).toBeVisible();
  await expect(page.getByText(/labels created/)).toHaveCount(0);

  await seed(job => { ready(job); job.state = 'finished'; job.approved_at = job.finished_at = '2026-01-01T00:00:00.000Z'; job.labels = ['One', 'Two'].map(name => ({ name, wanted: true, result: { status: 'done', text: 'Created.' } })); job.rows[0].result = { status: 'skipped', text: 'This item is no longer on the board.', at: job.finished_at }; for (const r of job.rows.slice(1)) r.result = { status: 'done', text: 'Created.', at: job.finished_at }; });
  await page.clock.install(); await open(page);
  await expect(page.getByText(/This item is no longer on the board/)).toBeVisible();
  await expect(page.locator('.linear-setup-done')).toHaveCSS('color', 'color(srgb 0.611961 0.829804 0.71549)');
  await expect(page.getByRole('link', { name: 'Go to board' })).toHaveCSS('border-radius', '7px');
  expect(await page.locator('.linear-setup-progress hr').evaluateAll(nodes => nodes.map(node => getComputedStyle(node).borderTopColor))).toEqual(Array(2).fill('rgb(58, 63, 72)'));
  await capture(page, 'finished-phone', 390, 1000);
  await page.getByRole('button', { name: 'View details' }).click();
  await expect(page.getByText('idea-6: Created.')).toBeVisible();
  await pollSetup(page, 10000);
  await expect(page.getByText('idea-6: Created.')).toBeVisible();
  await page.getByRole('button', { name: 'Start again' }).click();
  await expect(page.getByText('Comparing your board with Linear')).toBeVisible();
});

test('open clean editor on Approve does not freeze progress and refused stopped job offers Start again after team change', async ({ page }) => {
  await seed(job => { ready(job); for (const row of job.rows) row.action = 'leave'; job.rows[0].action = 'create'; });
  await open(page);
  await page.locator('.linear-setup-row').filter({ hasText: 'idea-7' }).getByRole('button', { name: 'Edit issue' }).click();
  await page.getByRole('button', { name: 'Approve and start' }).click();
  await expect(page.locator('#linear-setup').getByText('Moving your board to Linear', { exact: true }).or(page.locator('#linear-setup').getByText('✓ Board moved to Linear', { exact: true }))).toBeVisible();

  await seed(job => { ready(job); job.state = 'stopped'; job.approved_at = '2026-01-01T00:00:00.000Z'; job.reason = 'Linear refused this issue. Then resume.'; job.rows[0].result = { status: 'refused', text: 'Linear refused this issue.', at: job.approved_at }; });
  await open(page);
  await expect(page.getByRole('button', { name: 'Resume setup' })).toBeVisible();
  const changed = await page.evaluate(async input => {
    const url = '/wheelchair/api/linear-board/settings', cur = await (await fetch(url + '?' + new URLSearchParams(input))).json();
    return (await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, rev: cur.rev, on: true, follow: { kind: 'team', id: 'team-b' } }) })).status;
  }, input);
  expect(changed).toBe(200);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start again' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume setup' })).toHaveCount(0);
  await expect(page.getByText(/Resume will continue/)).toHaveCount(0);
  await page.evaluate(async input => {
    const url = '/wheelchair/api/linear-board/settings', cur = await (await fetch(url + '?' + new URLSearchParams(input))).json();
    await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, rev: cur.rev, on: true, follow: { kind: 'team', id: 'team-a' } }) });
  }, input);
});

test('phone proposal controls fit and remain usable', async ({ page }) => {
  await seed(job => { visual(job); if (process.env.T7_CAPTURE) { job.approved_at = '2026-01-01T00:00:00.000Z'; job.labels = [{ category: group.id, name: 'Shipping', team_id: 'team-a', wanted: true, result: null }]; } }); await page.setViewportSize({ width: 390, height: 2560 }); await open(page);
  await page.locator('.linear-setup-row').filter({ hasText: 'idea-1' }).getByRole('button', { name: 'Edit issue' }).click();
  await capture(page, 'proposal-phone', 390, 2560);
  for (const [item, text, expected] of [['idea-7', 'A useful idea', 0], ['idea-4', 'A useful idea', 0], ['idea-4', 'This idea will leave the board permanently.', 0], ['idea-3', 'This idea will leave the board permanently.', 4]]) {
    const line = page.locator(`.linear-setup-row[data-item="${item}"] .linear-setup-row-copy > div`).filter({ hasText: text }).last();
    const spacing = await line.evaluate(node => node.getBoundingClientRect().top - node.previousElementSibling.getBoundingClientRect().bottom);
    expect(Math.abs(spacing - expected)).toBeLessThanOrEqual(1);
  }
  await page.locator('.linear-setup-row').filter({ hasText: 'idea-1' }).getByRole('button', { name: 'Cancel' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  const controlBox = await page.locator('.linear-setup-controls').boundingBox(); expect(controlBox.x + controlBox.width).toBeLessThanOrEqual(390);
  await page.getByLabel('Search board items').fill('idea-1'); await expect(page.getByText('idea-1', { exact: true })).toBeVisible();
  await page.getByLabel('Action for idea-1').selectOption('leave'); await expect(page.getByLabel('Action for idea-1')).toHaveValue('leave');
});

test('hidden setup stops polling and a failed read offers retry', async ({ page, context }) => {
  await seed(job => { job.state = 'comparing'; });
  await page.addInitScript(() => { window.testHidden = false; Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.testHidden ? 'hidden' : 'visible' }); });
  await page.clock.install(); await open(page);
  await expect(page.getByText('Comparing your board with Linear')).toBeVisible(); await page.waitForLoadState('networkidle');
  let reads = 0; page.on('request', request => { if (request.url().includes('/linear-setup?')) reads++; });
  await page.evaluate(() => { window.testHidden = true; document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(12000); expect(reads).toBe(0);
  await page.evaluate(() => { window.testHidden = false; document.dispatchEvent(new Event('visibilitychange')); });
  await expect.poll(() => reads).toBeGreaterThan(0);
  await page.goto(`${server.url}/app/projects?machine=hub&project=%2Fproject&tab=work`);
  await expect(page.getByRole('tab', { name: 'Settings' })).toBeVisible();
  await context.setOffline(true);
  try {
    await page.getByRole('tab', { name: 'Settings' }).click(); await page.evaluate(() => { location.hash = 'linear-setup'; });
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  } finally { await context.setOffline(false); }
  await page.getByRole('button', { name: 'Try again' }).click(); await expect(page.getByText('Comparing your board with Linear')).toBeVisible();
});

test('a refused wake press keeps its reason beside the button across polls until dismissed', async ({ page }) => {
  await seed(job => { job.state = 'comparing'; job.wake.problem = 'stopped'; });
  await page.clock.install(); await open(page);
  await page.route('**/wheelchair/api/linear-setup/wake', route => route.fulfill({ status: 409, json: { detail: 'The lead could not restart.' } }));
  await page.getByRole('button', { name: 'Restart lead and ask again' }).click();
  const card = page.locator('.linear-setup-card').filter({ hasText: 'Restart lead and ask again' });
  await expect(card.getByText('The lead could not restart.')).toBeVisible();
  await pollSetup(page, 2000);
  await pollSetup(page, 2000);
  await expect(card.getByText('The lead could not restart.')).toBeVisible();
  await card.getByRole('button', { name: 'Dismiss' }).click();
  await expect(card.getByText('The lead could not restart.')).toHaveCount(0);
});

test('ready and settings captures use the real page', async ({ page }) => {
  await seed(job => { visual(job); if (process.env.T7_CAPTURE) { job.approved_at = '2026-01-01T00:00:00.000Z'; job.labels = [{ category: group.id, name: 'Shipping', team_id: 'team-a', wanted: true, result: null }]; } }); await page.setViewportSize({ width: 1280, height: 2200 }); await open(page);
  await page.locator('.linear-setup-row').filter({ hasText: 'idea-1' }).getByRole('button', { name: 'Edit issue' }).click();
  await capture(page, 'proposal-desktop', 1280, 2200);
  await page.getByRole('link', { name: '← Linear settings' }).click();
  await expect(page.locator('.linear-setup-entry')).toContainText('Review the proposed changes for 8 board items.');
  await capture(page, 'settings-phone', 390, 1100, '.linear-setup-entry');
});

test('new board items can be compared and merge target conflicts show in the row', async ({ page }) => {
  await seed(job => { ready(job); job.rows = job.rows.filter(row => row.item !== 'idea-0'); }); await open(page);
  await expect(page.getByText('1 item was added since.')).toBeVisible();
  await page.getByRole('button', { name: 'Compare them' }).click();
  await expect(page.getByText('Comparing your board with Linear')).toBeVisible();
  await seed(job => { ready(job); const source = job.rows.find(row => row.item === 'idea-0'); source.action = 'merge'; source.into = 'idea-1'; }); await open(page);
  await page.getByLabel('Search board items').fill('idea-1');
  const targetRow = page.locator('.linear-setup-row').filter({ hasText: 'idea-1' });
  await targetRow.getByLabel('Action for idea-1').selectOption('drop');
  await expect(targetRow.getByText('idea-0 is being merged into this item. Change that first.')).toBeVisible();
});

test('on hold, waiting, locked rows and labels follow the real view', async ({ page }) => {
  ctx.fake.fail('Issues', { status: 503, times: 5 });
  try {
    await seed(job => { ready(job); job.state = 'running'; job.approved_at = '2026-01-01T00:00:00.000Z'; job.labels = []; Object.assign(job.rows[0], { issue_id: 'waiting-id', attempt: 1 }); });
    await open(page); await expect(page.getByText('Waiting for Linear.')).toBeVisible();
  } finally { ctx.fake.fail('Issues', { times: 0 }); }
  const result = await page.evaluate(async input => {
    const url = '/wheelchair/api/linear-board/settings', current = await (await fetch(url + '?' + new URLSearchParams(input))).json();
    return (await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, rev: current.rev, on: false, follow: { kind: current.followed.kind, id: current.followed.id } }) })).status;
  }, input);
  expect(result).toBe(200); await page.reload();
  await expect(page.getByText('Turn Linear on for this project first.', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Resume setup' })).toBeDisabled();
  await seed(job => {
    ready(job); job.state = 'paused'; job.approved_at = '2026-01-01T00:00:00.000Z';
    Object.assign(job.rows[0], { issue_id: 'reserved', attempt: 99 });
    job.labels = [{ category: group.id, name: 'Shipping', team_id: 'team-a', wanted: true, id: 'locked-label-not-in-linear', attempt: 99, result: null }];
  });
  await page.evaluate(async input => {
    const url = '/wheelchair/api/linear-board/settings', current = await (await fetch(url + '?' + new URLSearchParams(input))).json();
    await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, rev: current.rev, on: false, follow: { kind: current.followed.kind, id: current.followed.id } }) });
  }, input);
  await open(page);
  const lockedRow = page.locator('.linear-setup-row').filter({ hasText: 'idea-7' });
  await expect(lockedRow.getByText('Being sent to Linear.')).toBeVisible();
  await expect(lockedRow.getByLabel('Action for idea-7')).toHaveCount(0);
  await expect(lockedRow.getByRole('button', { name: 'Edit issue' })).toHaveCount(0);
  await expect(page.locator('.linear-setup-card').filter({ hasText: 'Labels to create in Linear' })).toContainText('Being sent to Linear.');
  await page.evaluate(async input => { const url = '/wheelchair/api/linear-board/settings', current = await (await fetch(url + '?' + new URLSearchParams(input))).json(); await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, rev: current.rev, on: true, follow: { kind: current.followed.kind, id: current.followed.id } }) }); }, input);
  await seed(ready); await open(page); await expect(page.getByText("Can't be a Linear label")).toBeVisible();
});

test('loading remains visible until the real setup response arrives', async ({ page }) => {
  await seed(ready);
  await page.addInitScript(() => {
    const original = window.fetch;
    let release;
    const held = new Promise(resolve => { release = resolve; });
    window.releaseSetup = release;
    window.fetch = async (...args) => {
      const response = await original(...args);
      if (String(args[0]).includes('/linear-setup?')) await held;
      return response;
    };
  });
  await open(page); await expect(page.getByText('Loading setup…')).toBeVisible();
  await page.evaluate(() => window.releaseSetup());
  await expect(page.getByRole('heading', { name: 'Ready to approve' })).toBeVisible();
});

test('starting with every board item linked shows nothing to list', async ({ page }) => {
  const count = ctx.fake.data.issues.length;
  ctx.fake.data.issues.push(...Array.from({ length: 8 }, (_, index) => fixtures.issue(`linked-${index}`, 'team-a', 'open-a', 'person', 'person')));
  try {
    await seed(() => null); await signIn(page, { server });
    for (let index = 0; index < 8; index++) {
      const response = await page.evaluate(async ({ input, index }) => (await fetch('/wheelchair/api/linear-board/link', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...input, thread: `idea-${index}`, issue: `linked-${index}` }) })).status, { input, index });
      expect(response).toBe(200);
    }
    await page.goto(`${server.url}/app/projects?machine=hub&project=%2Fproject&tab=settings#linear`);
    const entry = page.locator('.linear-setup-entry'); await entry.getByRole('button', { name: 'Start setup' }).click();
    await expect(entry.getByText('Every board item already has an issue.')).toBeVisible();
  } finally { ctx.fake.data.issues.length = count; }
});

test('turning the board on shows the setup it started without a reload', async ({ page }) => {
  await seed(() => null); await signIn(page, { server });
  await page.goto(`${server.url}/app/projects?machine=hub&project=%2Fproject&tab=settings#linear`);
  const entry = page.locator('.linear-setup-entry'), toggle = page.getByRole('switch', { name: 'Show Linear issues on the board' });
  await expect(entry.getByRole('button')).toHaveText('Start setup');
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await toggle.click(); await expect(toggle).toHaveAttribute('aria-checked', 'true');
  expect(await entry.getByRole('button').innerText()).toBe('Open setup');
  await entry.getByRole('button').click();
  await expect(page.getByText('Comparing your board with Linear')).toBeVisible();
});

test('refused direct action reverts menu, shows error and Try again saves it', async ({ page }) => {
  await seed(ready); await open(page);
  const row = page.locator('.linear-setup-row').filter({ hasText: 'idea-7' });
  const menu = row.getByLabel('Action for idea-7');
  await expect(menu).toHaveValue('create');
  let failOnce = true;
  await page.route('**/wheelchair/api/linear-setup/row', route => {
    if (failOnce) {
      failOnce = false;
      return route.fulfill({ status: 503, json: { detail: 'Could not save that action.' } });
    }
    return route.continue();
  });
  await menu.focus();
  await menu.selectOption('leave');
  await expect(row.getByText('Could not save that action.')).toBeVisible();
  await expect(menu).toBeFocused();
  await expect(menu).toHaveValue('create');
  await row.getByRole('button', { name: 'Try again' }).click();
  await expect(row.getByText('Could not save that action.')).toHaveCount(0);
  await expect(page.locator('.linear-setup-group[data-action="leave"]').getByText('idea-7', { exact: true })).toBeVisible();
  expect((await read(page)).job.rows.find(r => r.item === 'idea-7').action).toBe('leave');
});

test('row save 409 reloads the newer setup immediately without polling', async ({ page }) => {
  await seed(ready); await page.clock.install(); await open(page);
  await expect(page.getByRole('heading', { name: 'Ready to approve' })).toBeVisible();
  const current = await read(page);
  const other = current.job.rows.find(r => r.item === 'idea-6');
  expect((await api(page, 'row', { id: current.job.id, item: other.item, row_rev: other.rev, action: 'drop' })).status).toBe(200);
  const target = current.job.rows.find(r => r.item === 'idea-7');
  expect((await api(page, 'row', { id: current.job.id, item: target.item, row_rev: target.rev, action: 'drop' })).status).toBe(200);
  const row = page.locator('.linear-setup-row').filter({ hasText: 'idea-7' });
  let reads = 0;
  const onReq = req => { if (req.url().includes('/linear-setup?') && req.method() === 'GET') reads++; };
  page.on('request', onReq);
  const postDone = page.waitForResponse(r => r.url().endsWith('/linear-setup/row') && r.status() === 409);
  await row.getByLabel('Action for idea-7').selectOption('leave');
  await postDone;
  await expect(page.locator('.linear-setup-group[data-action="drop"]').getByText('idea-6', { exact: true })).toBeVisible({ timeout: 2000 });
  await expect(page.locator('.linear-setup-group[data-action="drop"]').getByText('idea-7', { exact: true })).toBeVisible({ timeout: 2000 });
  await expect(page.locator('.linear-setup-group[data-action="drop"]').filter({ hasText: 'idea-7' }).getByText('Your project lead changed this row. Check it and save again.')).toBeVisible();
  const conflictRow = page.locator('.linear-setup-row').filter({ hasText: 'idea-7' });
  await expect(conflictRow.getByRole('button', { name: 'Dismiss' })).toBeVisible();
  await expect(conflictRow.getByRole('button', { name: 'Try again' })).toHaveCount(0);
  page.off('request', onReq);
  expect(reads).toBe(1);
});

test('open editor stays visible through search, filter and collapse until closed', async ({ page }) => {
  await seed(visual); await open(page);
  const createGroup = page.locator('.linear-setup-group[data-action="create"]');
  const row = page.locator('.linear-setup-row[data-item="idea-1"]');
  await row.getByRole('button', { name: 'Edit issue' }).click();
  await expect(row.getByLabel('Title')).toBeVisible();

  await page.getByLabel('Search board items').fill('no-such-item-anywhere');
  await expect(row).toBeVisible();
  await expect(row.getByLabel('Title')).toBeVisible();
  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(createGroup).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await page.getByLabel('Search board items').fill('');
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: 'Edit issue' }).click();
  await expect(row.getByLabel('Title')).toBeVisible();
  await page.getByLabel('Filter actions').selectOption('drop');
  await expect(row).toBeVisible();
  await expect(row.getByLabel('Title')).toBeVisible();
  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(createGroup).toHaveCount(0);
  await expect(row).toHaveCount(0);
  await page.getByLabel('Filter actions').selectOption('');
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: 'Edit issue' }).click();
  await expect(row.getByLabel('Title')).toBeVisible();
  const groupToggle = createGroup.locator('.linear-setup-group-toggle');
  await groupToggle.click();
  await expect(row).toBeVisible();
  await expect(row.getByLabel('Title')).toBeVisible();
  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(createGroup.locator('.linear-setup-rows')).toBeHidden();
  await expect(row).toBeHidden();
});

test('expanded group of seven collapses to edited row, filter leaves only it, and Show less keeps sixth row', async ({ page }) => {
  await seed(job => { ready(job); job.rows.find(row => row.item === 'idea-0').action = 'leave'; });
  await open(page);
  const createGroup = page.locator('.linear-setup-group[data-action="create"]');
  await createGroup.getByRole('button', { name: 'Show all 7' }).click();
  await expect(createGroup.locator('.linear-setup-row')).toHaveCount(7);

  const sixth = createGroup.locator('.linear-setup-row').nth(5);
  const editedItem = await sixth.getAttribute('data-item');
  const editedTitle = await sixth.locator('.linear-setup-row-copy > strong').textContent();
  const edited = createGroup.locator(`.linear-setup-row[data-item="${editedItem}"]`);
  await edited.getByRole('button', { name: 'Edit issue' }).click();
  await expect(edited.getByLabel('Title')).toBeVisible();

  await createGroup.locator('.linear-setup-group-toggle').click();
  await expect(createGroup.locator('.linear-setup-row')).toHaveCount(1);
  await expect(createGroup.locator('.linear-setup-row').first()).toContainText(editedTitle);
  await expect(edited.getByLabel('Title')).toBeVisible();
  await edited.getByRole('button', { name: 'Cancel' }).click();
  await expect(createGroup.locator('.linear-setup-rows')).toBeHidden();

  await createGroup.locator('.linear-setup-group-toggle').click();
  await expect(createGroup.locator('.linear-setup-row')).toHaveCount(7);
  await edited.getByRole('button', { name: 'Edit issue' }).click();
  await createGroup.getByRole('button', { name: 'Show less' }).click();
  await expect(createGroup.locator('.linear-setup-row')).toHaveCount(6);
  await expect(edited.getByLabel('Title')).toBeVisible();

  await page.getByLabel('Filter actions').selectOption('leave');
  await expect(createGroup.locator('.linear-setup-row')).toHaveCount(1);
  await expect(createGroup.locator('.linear-setup-row').first()).toContainText(editedTitle);
  await expect(edited.getByLabel('Title')).toBeVisible();
});

test('ready page uses singular and plural wording for newly added items', async ({ page }) => {
  await seed(job => { ready(job); job.rows = job.rows.filter(row => row.item !== 'idea-0'); });
  await open(page);
  await expect(page.getByText('1 item was added since.')).toBeVisible();
  await expect(page.getByText('1 items were added since.')).toHaveCount(0);

  await seed(job => { ready(job); job.rows = job.rows.filter(row => !['idea-0', 'idea-1'].includes(row.item)); });
  await open(page);
  await expect(page.getByText('2 items were added since.')).toBeVisible();

  await seed(job => {
    ready(job);
    job.state = 'finished';
    job.approved_at = job.finished_at = '2026-01-01T00:00:00.000Z';
    job.rows = job.rows.filter(row => row.item !== 'idea-0');
    for (const row of job.rows) row.result = { status: 'done', text: 'Created.', at: job.finished_at };
  });
  await open(page);
  await expect(page.getByText('1 item was added since. Start again to include it.')).toBeVisible();
});

test('group headings align flush with row titles at 15px on desktop and phone', async ({ page }) => {
  await seed(visual);
  for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 900 }]) {
    await page.setViewportSize(size);
    await open(page);
    const metrics = await page.locator('.linear-setup-group').first().evaluate(group => {
      const toggle = group.querySelector('.linear-setup-group-toggle');
      const title = group.querySelector('.linear-setup-row-copy > strong');
      return {
        toggleLeft: Math.round(toggle.getBoundingClientRect().left),
        titleLeft: Math.round(title.getBoundingClientRect().left),
        fontSize: getComputedStyle(toggle).fontSize,
        fontWeight: Number(getComputedStyle(toggle).fontWeight)
      };
    });
    expect(metrics.toggleLeft).toBe(metrics.titleLeft);
    expect(metrics.fontSize).toBe('15px');
    expect(metrics.fontWeight).toBeGreaterThanOrEqual(600);
  }
});

test('opening a create row editor shows the proposed title and saved idea description', async ({ page }) => {
  await seed(job => {
    ready(job);
    const row = job.rows.find(item => item.item === 'idea-1');
    Object.assign(row, { action: 'create', team_id: 'team-a', title_new: 'Proposed issue title', description: 'Proposed saved idea description' });
  });
  await open(page);
  await page.locator('.linear-setup-group[data-action="create"]').getByRole('button', { name: 'Show all 8' }).click();
  const row = page.locator('.linear-setup-row[data-item="idea-1"]');
  await row.getByRole('button', { name: 'Edit issue' }).click();
  await expect(row.getByLabel('Title')).toHaveValue('Proposed issue title');
  await expect(row.getByLabel('Description')).toHaveValue('Proposed saved idea description');
});

test('finished counts exclude items that already had issues', async ({ page }) => {
  await seed(job => {
    ready(job); job.state = 'finished'; job.approved_at = job.finished_at = '2026-01-01T00:00:00.000Z';
    for (const row of job.rows) row.result = { status: 'done', text: 'Created.', at: job.finished_at };
    for (const [row, action] of job.rows.slice(0, 3).map((row, i) => [row, ['drop', 'merge', 'link'][i]])) {
      row.action = action; row.result.text = 'Already has ABC-first.';
    }
  });
  await open(page);
  await expect(page.getByText('0 items linked to existing issues')).toBeVisible();
  await expect(page.getByText('0 ideas merged and permanently removed from the board')).toBeVisible();
  await expect(page.getByText('0 redundant ideas permanently removed from the board')).toBeVisible();
  await expect(page.getByText('3 items already had an issue')).toBeVisible();
  await seed(job => { ready(job); job.state = 'finished'; job.approved_at = job.finished_at = '2026-01-01T00:00:00.000Z'; for (const row of job.rows) row.result = { status: 'done', text: 'Created.', at: job.finished_at }; });
  await page.reload();
  await expect(page.getByText('already had an issue')).toHaveCount(0);
});


test('stopped and paused progress explains resume after the bar', async ({ page }) => {
  for (const state of ['stopped', 'paused']) {
    await seed(job => { ready(job); job.state = state; job.approved_at = '2026-01-01T00:00:00.000Z'; });
    await open(page);
    const bar = page.getByLabel('Setup progress');
    const explanation = page.getByText('Completed work is saved. Resume will continue with the remaining items.');
    const resume = page.getByRole('button', { name: 'Resume setup' });
    await expect(resume).toBeVisible();
    expect((await bar.boundingBox()).y).toBeLessThan((await explanation.boundingBox()).y);
    expect((await explanation.boundingBox()).y).toBeLessThan((await resume.boundingBox()).y);
  }
});

test('finished outcomes partition done actions, existing issues and skipped rows', async ({ page }) => {
  await seed(job => {
    ready(job); job.state = 'finished'; job.approved_at = job.finished_at = '2026-01-01T00:00:00.000Z';
    const rows = job.rows, actions = ['create', 'link', 'merge', 'drop', 'leave'];
    while (rows.length < 11) rows.push(structuredClone(rows[0]));
    rows.forEach((row, i) => {
      row.action = actions[i % 5];
      row.result = { status: i === 10 ? 'skipped' : 'done', text: i === 10 ? 'Skipped.' : i >= 5 ? 'Already has ABC-first.' : 'Done.' };
    });
  });
  await open(page);
  for (const line of ['1 issue created', '1 item linked to existing issues', '1 idea merged and permanently removed from the board', '1 redundant idea permanently removed from the board', '1 item left as it was', '5 items already had an issue', '1 item skipped']) await expect(page.getByText(line, { exact: true })).toBeVisible();
  const numbers = await page.locator('.linear-setup-progress p > b').allTextContents();
  expect(numbers.map(Number).filter(Number.isFinite).reduce((a, b) => a + b, 0)).toBe(11);
});

test('row edit buttons follow their explanation on the same line and hide in editors', async ({ page }) => {
  await seed(visual);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 1000 }); await open(page);
    for (const [action, name, line] of [['link', 'Change issue', /^A useful idea Change issue$/], ['create', 'Edit issue', /^A useful idea Edit issue$/], ['merge', 'Change item', /^Into: .+ · Change item$/]]) {
      const row = page.locator(`.linear-setup-group[data-action="${action}"] .linear-setup-row`).first();
      const button = row.getByRole('button', { name });
      const relation = await button.evaluate(node => {
        const range = document.createRange(); range.selectNodeContents(node.parentNode.firstChild);
        const text = range.getBoundingClientRect(), button = node.getBoundingClientRect();
        return { textBottom: text.bottom, buttonBottom: button.bottom, line: node.parentNode.textContent };
      });
      expect(relation.line).toMatch(line);
      expect(Math.abs(relation.textBottom - relation.buttonBottom)).toBeLessThan(5);
      await button.click(); await expect(button).toHaveCount(0);
      await row.getByRole('button', { name: 'Cancel' }).click();
    }
  }
});

test('desktop setup controls use full height while inline controls remain compact', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 }); await seed(visual); await open(page);
  for (const locator of [page.getByRole('button', { name: 'Approve and start' }), page.getByLabel('Search board items'), page.locator('.linear-setup-row select').first()]) expect((await locator.boundingBox()).height).toBeGreaterThanOrEqual(42);
  expect((await page.getByRole('button', { name: 'Change issue' }).first().boundingBox()).height).toBeLessThan(42);
  await page.getByRole('button', { name: 'Edit issue' }).first().click();
  const editor = page.locator('.linear-setup-editor');
  for (const control of [editor.getByRole('button', { name: 'Done' }), editor.getByLabel('Title'), editor.getByLabel('Description')]) await expect(control).toHaveCSS('font-size', '12px');
  await editor.getByRole('button', { name: 'Cancel' }).click();
  for (const [state, name] of [['running', 'Pause setup'], ['stopped', 'Resume setup'], ['finished', 'Go to board']]) {
    await seed(job => { ready(job); job.state = state; job.approved_at = '2026-01-01T00:00:00.000Z'; if (state === 'finished') for (const row of job.rows) row.result = { status: 'done', text: 'Created.' }; });
    await open(page); expect((await page.getByText(name, { exact: true }).boundingBox()).height).toBeGreaterThanOrEqual(42);
  }
});

test('stopped attention group divides each refused item from its heading', async ({ page }) => {
  await seed(job => { ready(job); job.state = 'stopped'; job.approved_at = '2026-01-01T00:00:00.000Z'; for (const row of job.rows.slice(0, 2)) row.result = { status: 'refused', text: 'Linear refused this issue.' }; });
  await open(page);
  const group = page.locator('.linear-setup-group').filter({ hasText: 'Needs attention' });
  await expect(group.locator('.linear-setup-row')).toHaveCount(2);
  await expect(group.locator('.linear-setup-group-head')).toContainText('2');
  expect(await group.locator('.linear-setup-group-head').evaluate(node => parseFloat(getComputedStyle(node).borderBottomWidth))).toBeGreaterThan(0);
});

test('moving phone card fits with the full mockup counts', async ({ page }) => {
  ctx.fake.fail('Issues', { status: 503, times: 100 });
  await seed(job => {
    ready(job); job.state = 'running'; job.approved_at = '2026-01-01T00:00:00.000Z';
    const actions = [...Array(23).fill('create'), ...Array(14).fill('link'), ...Array(8).fill('create'), ...Array(4).fill('link'), ...Array(4).fill('merge'), ...Array(2).fill('drop'), ...Array(5).fill('leave')];
    job.rows = actions.map((action, i) => ({ ...structuredClone(job.rows[i % job.rows.length]), item: i === 37 ? 'idea-0' : `fixture-${i}`, action, result: i < 37 ? { status: 'done', text: 'Done.' } : null }));
    job.labels = ['One', 'Two'].map(name => ({ name, wanted: true, result: { status: 'done', text: 'Created.' } }));
  });
  await page.setViewportSize({ width: 390, height: 900 }); await open(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const card = page.locator('.linear-setup-progress-details');
  await expect(card).toContainText('2 labels created · 23 issues created · 14 items linked');
  await expect(card).toContainText('8 issues to create · 4 items to link · 4 ideas to merge · 2 ideas to drop · 5 items to leave');
  const box = await card.boundingBox(); expect(box.y + box.height).toBeLessThanOrEqual(890);
  await capture(page, 'progress-phone', 390, 900); await capture(page, 'progress-desktop', 1280, 800);
  ctx.fake.fail('Issues', { times: 0 });
});

test('proposal filter sizes to its choice and search fills its row', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium');
  await seed(visual); await page.setViewportSize({ width: 1280, height: 2200 }); await open(page);
  const filter = page.getByLabel('Filter actions'), search = page.getByLabel('Search board items'), controls = page.locator('.linear-setup-controls');
  await expect(search).toHaveAttribute('placeholder', '⌕ Search board items');
  const first = await filter.boundingBox(), field = await search.boundingBox(), row = await controls.boundingBox();
  expect(first.width).toBeLessThanOrEqual(125); expect(Math.abs(field.width + first.width + 8 - row.width)).toBeLessThan(2);
  await filter.selectOption('merge'); expect((await filter.boundingBox()).width).toBeGreaterThan(first.width);
  await page.setViewportSize({ width: 390, height: 2560 });
  expect(Math.abs((await filter.boundingBox()).width - (await search.boundingBox()).width)).toBeLessThan(2);
});

test('phone approval padding and editor to select spacing', async ({ page }) => {
  await seed(job => { visual(job); job.approved_at = '2026-01-01T00:00:00.000Z'; job.labels = [{ category: group.id, name: 'Shipping', team_id: 'team-a', wanted: true, result: null }]; }); await page.setViewportSize({ width: 390, height: 2560 }); await open(page);
  await expect(page.getByRole('heading', { name: 'Ready to approve' })).toBeVisible();
  await expect(page.locator('.linear-setup-meta')).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
  await expect(page.locator('.linear-setup-row-copy .linear-setup-muted').first()).toHaveCSS('color', 'color(srgb 0.670196 0.693333 0.733922)');
  await expect(page.locator('.linear-setup-warning').first()).toHaveCSS('color', 'color(srgb 0.92549 0.821569 0.627451)');
  await expect(page.getByLabel('Search board items')).toHaveCSS('border-radius', '7px');
  await expect(page.locator('.linear-setup-chip').first()).toHaveCSS('background-color', 'rgb(42, 47, 56)');
  await expect(page.locator('.linear-setup-group-toggle').first()).toHaveCSS('font-weight', '700');
  await expect(page.locator('.linear-setup-approve button.primary')).toHaveCSS('border-radius', '7px');
  await expect(page.locator('.linear-setup-approve button.primary')).toHaveCSS('font-weight', '650');
  await expect(page.locator('.linear-setup-chip').first()).toHaveCSS('border-top-color', 'color(srgb 0.287412 0.30702 0.342314)');
  const more = page.locator('.linear-setup-more').first();
  await expect(more).toHaveCSS('background-color', 'rgb(28, 31, 37)');
  await expect(more).toHaveCSS('border-top-color', 'rgb(58, 63, 72)');
  const card = page.locator('.linear-setup-approve');
  await page.evaluate(() => document.fonts.ready);
  const padding = await card.evaluate((node) => { const a = node.getBoundingClientRect(), b = node.querySelector('button.primary').getBoundingClientRect(); return a.bottom - b.bottom; });
  expect(padding).toBeCloseTo(15, 0);
  const approvalGap = await card.evaluate(node => node.querySelector('button.primary').getBoundingClientRect().top - node.querySelector('.linear-setup-muted').getBoundingClientRect().bottom);
  expect(Math.abs(approvalGap - 18)).toBeLessThanOrEqual(1);
  const row = page.locator('.linear-setup-row[data-item="idea-1"]');
  const gap = () => row.evaluate(node => node.querySelector(':scope > select').getBoundingClientRect().top - node.querySelector('.linear-setup-row-copy').lastElementChild.getBoundingClientRect().bottom);
  expect(await gap()).toBeCloseTo(10, 0);
  await row.getByRole('button', { name: 'Edit issue' }).click();
  await expect(row.locator('.linear-setup-editor')).toBeVisible();
  await expect(row.locator('.linear-setup-editor')).toHaveCSS('color', 'color(srgb 0.670196 0.693333 0.733922)');
  await expect(row.locator('.linear-setup-editor label').first()).toHaveCSS('color', 'rgb(197, 202, 211)');
  await expect(page.locator('.linear-setup-inline-btn').first()).toHaveCSS('color', 'color(srgb 0.54651 0.730353 0.904784)');
  await expect(page.getByRole('link', { name: '← Linear settings' })).toHaveCSS('color', 'color(srgb 0.54651 0.730353 0.904784)');
  await expect(page.locator('.linear-setup-group-head').first()).toHaveCSS('border-bottom-color', 'color(srgb 0.199216 0.218824 0.254118)');
  await expect(row.locator('.linear-setup-editor > strong')).toHaveCSS('color', 'color(srgb 0.670196 0.693333 0.733922)');
  await expect(page.locator('.linear-setup-row').first()).toHaveCSS('border-bottom-color', 'color(srgb 0.199216 0.218824 0.254118)');
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 2560 });
    const styles = await page.locator('#linear-setup').evaluate(root => {
      const style = node => { const s = getComputedStyle(node); return { background: s.backgroundColor, border: s.borderTopColor }; };
      return { card: style(root.querySelector('.linear-setup-card')), editor: style(root.querySelector('.linear-setup-editor')),
        controls: [...root.querySelectorAll('.linear-setup-controls input, .linear-setup-controls select, .linear-setup-row > select, .linear-setup-editor input, .linear-setup-editor select, .linear-setup-editor textarea')].map(style) };
    });
    for (const surface of await page.locator('.linear-setup-card, .linear-setup-group, .linear-setup-count, .linear-setup-editor').all()) await expect(surface).toHaveCSS('border-top-color', 'rgb(58, 63, 72)');
    expect(styles.controls.length).toBeGreaterThanOrEqual(5);
    for (const control of styles.controls) {
      expect(control.background).toBe(styles.card.background);
      expect(control.background).not.toBe(styles.editor.background);
      expect(control.border).toBe('rgb(58, 63, 72)');
    }
  }
  await page.setViewportSize({ width: 390, height: 2560 });
  expect(await gap()).toBeCloseTo(10, 0);
  await page.setViewportSize({ width: 1280, height: 2200 });
  expect(await row.evaluate(node => node.getBoundingClientRect().bottom - node.querySelector('.linear-setup-editor').getBoundingClientRect().bottom)).toBeLessThan(16);
});
