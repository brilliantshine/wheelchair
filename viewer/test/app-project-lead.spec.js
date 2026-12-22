'use strict';

// Project leads in the browser (viewer/pages/): the pinned rows and path headings in the thread
// list, the lead's own thread page, the pop-up's two conversations and the Settings switch,
// against the real hub behind a real viewer server with the fake machine service.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { api, card, machinePost } = require('./helpers/app');

const SIZES = [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]];
const captureDir = process.env.WHEELCHAIR_PROJECT_MEMORY_CAPTURES;

async function captureMemory(page, state) {
  if (!captureDir || test.info().project.name !== 'chromium') return;
  await page.screenshot({ path: path.join(captureDir, `project-memory-${state}.png`) });
}

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

async function settings(value) {
  const res = await api(ctx, '/settings/preferences', { method: 'PUT', body: value });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
}
const make = (project, title) => ctx.make({ cli: 'claude', project, title });
const statusOf = async (threadId) => (await api(ctx, '/project-lead?thread=' + threadId)).body;
const assistantId = async () => (await api(ctx, '/assistant')).body.thread;
const records = async () => (await api(ctx, '/threads?view=list')).body.threads.filter((t) => t.project_lead);
async function leadFor(project, machine = 'hub') {
  const res = await api(ctx, '/project-leads', { method: 'POST', body: { machine, path: project } });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body.thread;
}
async function startLiveLead(leadId) {
  const res = await api(ctx, `/threads/${leadId}/messages`, { method: 'POST', body: { text: 'Start project lead' } });
  expect([200, 202]).toContain(res.status);
  let name = null;
  await expect.poll(async () => {
    const t = await api(ctx, `/threads/${leadId}/chat`);
    const s = (t.body?.thread?.sessions || []).find((row) => row.role === 'lead' && row.live);
    name = s?.name || null;
    return Boolean(name);
  }).toBe(true);
  return name;
}
// Gives a conversation thread a lead session (a copy of an ordinary one) and a transcript.
async function seed(id, from, lines, live = true) {
  const source = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${from}.json`), 'utf8')).sessions[0];
  const name = `wc-${id}-lead`;
  await ctx.patch(id, (t) => { t.sessions = [{ ...source, name, live }]; });
  await ctx.timedTranscript(id, [['human', 'hello', '2025-12-31T00:00:00.000Z'], ...lines]);
  return name;
}
const open = (page, route) => page.goto(`${ctx.server.url}/app/${route}`);
const thread = (page, id) => open(page, 'thread?id=' + id);
const switchTo = (page, name) => page.locator('.lead-switch').getByRole('button', { name, exact: true });
const posted = (page, id) => page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/api/threads/${id}/messages`));

async function attachFiles(page, button, files) {
  await expect(button).toBeEnabled();
  const chooser = page.waitForEvent('filechooser');
  await button.click();
  await (await chooser).setFiles(files);
}

for (const [name, size] of SIZES) {
  test(`thread list pins each project's lead above its threads, before and after it has a chat (${name})`, async ({ page }) => {
    const usage = await make('/tmp/work/wheelchair', 'Usage page');
    await make('/tmp/work/home', 'Kitchen dashboard');
    await page.setViewportSize(size);
    await settings({ project_leads: 'on' });
    await open(page, 'threads');
    const items = page.locator('#list > li');
    await expect(page.locator('.lead-row')).toHaveCount(2);
    await expect(items).toHaveText([/^home$/, /^home lead\s*Ask about this project$/, /Kitchen dashboard/, /^wheelchair$/, /^wheelchair lead\s*Ask about this project$/, /Usage page/]);
    await expect(page.locator('.lead-row .dotmark').first()).not.toHaveClass(/blue|amber/);

    const id = await leadFor('/tmp/work/wheelchair');
    const session = await seed(id, usage.id, [['assistant', 'The Usage page needs a decision on the plan.', '2026-01-01T00:00:00.000Z']]);
    const made = await card(ctx, id, session, { kind: 'question', fits: 'x', question: 'Which?', why: 'y', options: [{ id: 'a', label: 'A', consequence: 'c' }, { id: 'b', label: 'B', consequence: 'd' }], leaning: 'a' });
    expect(made.status, JSON.stringify(made.body)).toBe(202);
    await page.reload();
    const row = page.locator(`.lead-row[data-id="${id}"]`);
    await expect(row.locator('.assistant-preview')).toHaveText('The Usage page needs a decision on the plan.');
    await expect(row.locator('.badge.warn')).toHaveText('1 needs you');
    await expect(row.locator('a.title')).toHaveAttribute('href', `/wheelchair/app/thread?id=${id}`);
    // The record is its pinned row only: never an ordinary row, nor in Archived.
    await expect(page.locator(`#list li[data-id="${id}"]`)).toHaveCount(1);
    await expect(page.locator('#list li.row:not(.lead-row)')).toHaveCount(2);
    await page.getByRole('button', { name: 'Archived' }).click();
    await expect(page.locator('#list li.row')).toHaveCount(0);
    await page.getByRole('button', { name: /Back to threads/ }).click();

    await settings({ project_leads: 'off' });
    await page.reload();
    await expect(page.locator('#list li.row')).toHaveCount(2);
    await expect(page.locator('.lead-row')).toHaveCount(0);
    await expect(page.locator(`#list li[data-id="${id}"]`)).toHaveCount(0);
  });
}

test('thread list groups by machine and exact path, and names same-named folders apart', async ({ page }) => {
  const first = await make('/home/ann/code/app', 'First');
  const alias = await make('/home/ann/code/app', 'Alias');
  const other = await make('/Users/bo/old/app', 'Older');
  const remote = await make('/home/ann/code/app', 'Remote');
  const entry = { name: 'local-host', address: '127.0.0.1', port: ctx.machine.port, secret: ctx.machine.secret };
  await fs.writeFile(path.join(ctx.state, 'machine.json'), JSON.stringify({ host: entry.address, port: entry.port }));
  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({
    'local-host': entry,
    'other-host': { ...entry, name: 'other-host', address: 'localhost' },
  }));
  await ctx.patch(alias.id, (t) => { t.machine = 'local-host'; });
  await ctx.patch(remote.id, (t) => { t.machine = 'other-host'; t.archived = true; });
  const labels = page.locator('#list > li.group-label');
  // Off, and on one machine under two of its names: the paths tell the two folders apart.
  await open(page, 'threads');
  await expect(page.locator('#list li.row')).toHaveCount(3);
  // Polled: the page first draws the list it cached.
  const sorted = (locator) => async () => (await locator.allTextContents()).sort();
  await expect.poll(sorted(labels)).toEqual(['~/code/app', '~/old/app']);
  await expect(labels.first()).toHaveCSS('text-transform', 'none');

  await ctx.patch(remote.id, (t) => { t.archived = false; });
  await ctx.patch(other.id, (t) => { t.archived = true; });
  await settings({ project_leads: 'on' });
  await page.reload();
  await expect.poll(sorted(labels)).toEqual(['~/code/app · local-host', '~/code/app · other-host']);
  await expect.poll(sorted(page.locator('.lead-row a.title'))).toEqual(['~/code/app lead · local-host', '~/code/app lead · other-host']);
  // Both names of the local machine are in the one group.
  await expect(page.locator('#list > li.row:not(.lead-row)')).toHaveCount(3);
  await expect(page.locator(`#list > li[data-id="${first.id}"]`)).toHaveCount(1);
});

test('clicking an unstarted project lead row makes its record and opens its thread, starting nothing', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const started = ctx.machine.sessions.size;
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, 'threads');
  expect(await records()).toHaveLength(0);
  await page.locator('.lead-row a.title').click();
  await page.waitForURL(/\/app\/thread\?id=/);
  const [record] = await records();
  expect(new URL(page.url()).searchParams.get('id')).toBe(record.id);
  await expect(page.locator('#head h1')).toHaveText('wheelchair lead');
  await expect(page.locator('#head .meta')).toHaveText('wheelchair on hub');
  for (const label of ['Archive', 'Export', 'Agents']) await expect(page.locator('#head').getByText(label, { exact: true })).toHaveCount(0);
  await expect(page.locator('#msg')).toHaveAccessibleName('Message the project lead');
  await expect(page.locator('#msg')).toHaveAttribute('placeholder', 'Message the project lead');
  await expect(page.locator('#msg')).toBeEnabled();
  await expect(page.locator('#attach')).toBeVisible();
  await expect(page.locator('#attach')).toBeEnabled();
  for (const hidden of ['.col-side', '#copy', '#dead', '#composer .hint']) await expect(page.locator(hidden)).toBeHidden();
  await expect(page.locator('.lead-row.current')).toHaveCount(1);
  expect(ctx.machine.sessions.size).toBe(started);
});

test('the project lead page records what was seen under its own conversation', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ assistant: 'on', project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  const at = '2026-01-01T00:00:00.000Z';
  await seed(id, usage.id, [['assistant', 'Here is where things stand.', at]]);
  await thread(page, id);
  await expect(page.locator('.lead-by-name')).toHaveText('wheelchair lead');
  expect(await page.evaluate((key) => localStorage.getItem(key), 'wc-seen:' + id)).toBe(at);
  // Its own page offers the assistant only.
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel h1')).toHaveText('Assistant');
  await expect(page.locator('.lead-switch')).toBeHidden();
});

test('on a project thread page the pop-up opens its lead, with a switch to the assistant', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ assistant: 'on', project_leads: 'on' });
  const assistant = await assistantId();
  await thread(page, usage.id);
  const float = page.locator('.wc-asst-float');
  await expect(float).toContainText('wheelchair lead');
  await page.waitForTimeout(1000);
  expect((await statusOf(usage.id)).thread).toBeNull();   // loading the button makes nothing
  await float.click();
  await expect.poll(async () => (await statusOf(usage.id)).thread).toBeTruthy();
  const lead = (await statusOf(usage.id)).thread;
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('h1')).toHaveText('wheelchair lead');
  await expect(switchTo(page, 'wheelchair lead')).toHaveAttribute('aria-pressed', 'true');
  await expect(panel.getByRole('link', { name: /Open thread/ })).toHaveAttribute('href', `/wheelchair/app/thread?id=${lead}`);
  await expect(panel.locator('.wc-asst-stopped')).toBeHidden();   // never started is not stopped
  const input = panel.locator('.wc-asst-input');
  await input.fill('a draft for the project lead');
  await expect(panel.getByRole('button', { name: 'Send' })).toBeEnabled();

  await switchTo(page, 'Assistant').click();
  await expect(panel.locator('h1')).toHaveText('Assistant');
  await expect(input).toHaveAccessibleName('Message the assistant');
  await expect(input).toHaveValue('');
  await expect(panel.getByRole('link', { name: /Open thread/ })).toHaveAttribute('href', `/wheelchair/app/thread?id=${assistant}`);
  await input.fill('to the assistant');
  await expect(panel.getByRole('button', { name: 'Send' })).toBeEnabled();
  let sent = posted(page, assistant);
  await panel.getByRole('button', { name: 'Send' }).click();
  expect((await sent).postDataJSON()).toEqual({ text: 'to the assistant' });

  await switchTo(page, 'wheelchair lead').click();
  await expect(input).toHaveValue('a draft for the project lead');
  await page.route(`**/api/threads/${lead}/messages`, (route) => route.fulfill({ status: 202, json: { queued: true } }));
  sent = posted(page, lead);
  await panel.getByRole('button', { name: 'Send' }).click();
  expect((await sent).postDataJSON()).toEqual({ text: 'a draft for the project lead' });
  await expect(input).toHaveValue('');
  await expect(panel.locator('.wc-asst-human', { hasText: 'a draft for the project lead' })).toBeVisible();

  // Switched off while the panel is open: only the assistant is left.
  await settings({ project_leads: 'off' });
  await expect(panel.locator('h1')).toHaveText('Assistant', { timeout: 15000 });
  await expect(page.locator('.lead-switch')).toBeHidden();
});

test('the pop-up opens the assistant on pages with no project lead', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  const old = await make('/tmp/work/gone', 'Archived work');
  await ctx.patch(old.id, (t) => { t.archived = true; });
  await settings({ assistant: 'on', project_leads: 'on' });
  const own = await leadFor('/tmp/work/wheelchair');
  const before = (await records()).length;
  // The control: this same world does offer a lead on a live project's page.
  await thread(page, usage.id);
  await expect(page.locator('.wc-asst-float')).toContainText('wheelchair lead');
  for (const route of ['thread?id=' + own, 'thread?id=' + old.id, 'threads']) {
    await open(page, route);
    await page.locator('.wc-asst-float').click();
    await expect(page.locator('.wc-asst-panel h1')).toHaveText('Assistant');
    await expect(page.locator('.lead-switch')).toBeHidden();
  }
  expect(await records()).toHaveLength(before);
});

test('with one setting on the pop-up offers that one with no switch', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ assistant: 'on' });
  await thread(page, usage.id);
  await expect(page.locator('.wc-asst-float')).toContainText('Assistant');
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel h1')).toHaveText('Assistant');
  await expect(page.locator('.lead-switch')).toBeHidden();

  await settings({ assistant: 'off', project_leads: 'on' });
  await thread(page, usage.id);
  await expect(page.locator('.wc-asst-float')).toContainText('wheelchair lead');
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel h1')).toHaveText('wheelchair lead');
  await expect(page.locator('.lead-switch')).toBeHidden();
  for (const route of ['threads', 'agents']) {
    const asked = page.waitForResponse((r) => r.url().endsWith('/api/assistant'));
    await open(page, route);
    await asked;
    await page.waitForTimeout(1000);
    await expect(page.locator('.wc-asst-float, .wc-asst-panel')).toHaveCount(0);
  }
});

test('the unread dot is kept for each conversation', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  const at = '2026-01-01T10:00:00.000Z';
  await seed(id, usage.id, [['assistant', 'News from the project', at]]);
  await thread(page, usage.id);
  // Having seen something newer elsewhere does not count here.
  await page.evaluate(() => { localStorage.setItem('wc-assistant-seen', '2030-01-01T00:00:00.000Z'); localStorage.setItem('wc-seen:someone-else', '2030-01-01T00:00:00.000Z'); });
  await page.reload();
  await expect(page.locator('.wc-asst-unread')).toBeVisible();
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel')).toContainText('News from the project');
  expect(await page.evaluate((key) => localStorage.getItem(key), 'wc-seen:' + id)).toBe(at);
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.wc-asst-unread')).toBeHidden();
});

test('the Settings switch turns project leads on and off', async ({ page }) => {
  await open(page, 'settings#leads');
  const row = page.locator('#project-leads-setting');
  await expect(row).toContainText('A lead for each project that knows its threads and its work.');
  const value = async () => (await api(ctx, '/settings')).body.project_leads;
  await expect(row.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await row.getByRole('radio', { name: 'On' }).click();
  await expect(row.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  expect(await value()).toBe('on');
  await page.reload();
  await expect(row.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  await row.getByRole('radio', { name: 'Off' }).click();
  await expect(row.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  expect(await value()).toBe('off');
});

test('a message to a project lead with no live lead clears the draft in both composers and shows a start failure', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  ctx.machine.startOk = false;

  await thread(page, id);
  await page.locator('#msg').fill('from the thread page');
  await page.locator('#send').click();
  await expect(page.locator('#msg')).toHaveValue('');
  await expect(page.locator('#dead')).toContainText('start refused');
  await expect(page.locator('#dead').getByRole('button', { name: 'Restart lead' })).toBeVisible();
  await expect(page.locator('#msg')).toBeEnabled();

  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await panel.locator('.wc-asst-input').fill('from the pop-up');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.locator('.wc-asst-input')).toHaveValue('');
  await expect(panel.locator('.wc-asst-stopped')).toContainText('start refused');
  await expect(panel.getByRole('button', { name: 'Restart' })).toBeVisible();
});

// The same handling with the hub's answer stubbed, so the pages are checked before it can give it.
test('a queued answer with a start error clears the draft and shows Restart in both composers', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  let count = 0;
  await page.route(`**/api/threads/${id}/messages`, (route) => { count++; return route.fulfill({ status: 202, json: { queued: true, start_error: 'start refused' } }); });

  await thread(page, id);
  await expect(page.locator('#dead')).toBeHidden();
  await page.locator('#msg').fill('from the thread page');
  await page.locator('#send').click();
  await expect(page.locator('#dead')).toContainText('start refused');
  await expect(page.locator('#dead').getByRole('button', { name: 'Restart lead' })).toBeVisible();
  await expect(page.locator('#msg')).toHaveValue('');
  await expect(page.locator('#msg')).toBeEnabled();
  await expect(page.locator('.bubble.human.pending')).toContainText('from the thread page');

  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await panel.locator('.wc-asst-input').fill('from the pop-up');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.locator('.wc-asst-stopped')).toContainText('start refused');
  await expect(panel.getByRole('button', { name: 'Restart' })).toBeVisible();
  await expect(panel.locator('.wc-asst-input')).toHaveValue('');
  await expect(panel.locator('.wc-asst-input')).toBeEnabled();
  expect(count).toBe(2);
});

test('on Projects the pop-up offers the selected project lead and updates when switching projects', async ({ page }) => {
  const wc = await make('/tmp/work/wheelchair', 'Usage page');
  const home = await make('/tmp/work/home', 'Kitchen dashboard');
  await settings({ assistant: 'on', project_leads: 'on' });
  await page.setViewportSize({ width: 1280, height: 800 });

  await open(page, 'projects');
  const float = page.locator('.wc-asst-float');
  const panel = page.locator('.wc-asst-panel');
  await expect(float).toContainText('Assistant');

  // Selecting a project switches the floating button to that project's lead with a switch to Assistant.
  await page.locator('#side-projects button.side-row', { hasText: 'wheelchair' }).click();
  await expect(float).toContainText('wheelchair lead');
  await float.click();
  await expect(panel.locator('h1')).toHaveText('wheelchair lead');
  await expect(switchTo(page, 'wheelchair lead')).toHaveAttribute('aria-pressed', 'true');
  await expect(switchTo(page, 'Assistant')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(async () => (await statusOf(wc.id)).thread).toBeTruthy();
  const wcLead = (await statusOf(wc.id)).thread;
  await expect(panel.getByRole('link', { name: /Open thread/ })).toHaveAttribute('href', `/wheelchair/app/thread?id=${wcLead}`);
  await panel.getByRole('button', { name: 'Close' }).click();

  // Switching to another project replaces the lead conversation with the new project's lead.
  await page.locator('#side-projects button.side-row', { hasText: 'home' }).click();
  await expect(float).toContainText('home lead');
  await float.click();
  await expect(panel.locator('h1')).toHaveText('home lead');
  await expect.poll(async () => (await statusOf(home.id)).thread).toBeTruthy();
  const homeLead = (await statusOf(home.id)).thread;
  expect(homeLead).not.toBe(wcLead);
  await expect(panel.getByRole('link', { name: /Open thread/ })).toHaveAttribute('href', `/wheelchair/app/thread?id=${homeLead}`);
  await panel.getByRole('button', { name: 'Close' }).click();

  // Returning to All projects drops the project lead and leaves Assistant.
  await page.locator('#side-projects button.side-row', { hasText: 'All projects' }).click();
  await expect(float).toContainText('Assistant');
  await float.click();
  await expect(panel.locator('h1')).toHaveText('Assistant');
  await expect(page.locator('.lead-switch')).toBeHidden();
});

test('on Projects with only project leads on, the button appears only when a project is selected', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await make('/tmp/work/home', 'Kitchen dashboard');
  await settings({ assistant: 'off', project_leads: 'on' });
  await page.setViewportSize({ width: 1280, height: 800 });

  await open(page, 'projects');
  await expect(page.locator('#side-projects button.side-row', { hasText: 'wheelchair' })).toBeVisible();
  await expect(page.locator('.wc-asst-float')).toHaveCount(0);

  await page.locator('#side-projects button.side-row', { hasText: 'wheelchair' }).click();
  await expect(page.locator('.wc-asst-float')).toContainText('wheelchair lead');
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel h1')).toHaveText('wheelchair lead');
  await expect(page.locator('.lead-switch')).toBeHidden();
  await page.locator('.wc-asst-panel').getByRole('button', { name: 'Close' }).click();

  await page.locator('#side-projects button.side-row', { hasText: 'All projects' }).click();
  await expect(page.locator('.wc-asst-float')).toHaveCount(0);

  await page.locator('#side-projects button.side-row', { hasText: 'home' }).click();
  await expect(page.locator('.wc-asst-float')).toContainText('home lead');
});

test('on Projects a saved project with no threads offers its lead, and switching drops the old lead while loading', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  const settingsFile = path.join(ctx.state, 'settings.json');
  const current = JSON.parse(await fs.readFile(settingsFile, 'utf8'));
  current.saved_dirs = [{ machine: 'hub', name: 'fresh', path: '/tmp/work/fresh' }];
  await fs.writeFile(settingsFile, JSON.stringify(current));
  await settings({ assistant: 'on', project_leads: 'on' });
  await page.setViewportSize({ width: 1280, height: 800 });

  await open(page, 'projects');
  const float = page.locator('.wc-asst-float');
  const panel = page.locator('.wc-asst-panel');
  await page.locator('#side-projects button.side-row', { hasText: 'wheelchair' }).click();
  await expect(float).toContainText('wheelchair lead');

  // Hold the lookup for the saved project so we can confirm the old lead is dropped immediately.
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/project-lead?*', async (route) => {
    if (route.request().url().includes('fresh')) await held;
    await route.continue();
  });

  await page.locator('#side-projects button.side-row', { hasText: 'fresh' }).click();
  await expect(float).toContainText('Assistant');
  await expect(float).not.toContainText('wheelchair lead');

  release();
  await expect(float).toContainText('fresh lead');
  await float.click();
  await expect(panel.locator('h1')).toHaveText('fresh lead');
  await expect(switchTo(page, 'fresh lead')).toHaveAttribute('aria-pressed', 'true');
  await expect(switchTo(page, 'Assistant')).toHaveAttribute('aria-pressed', 'false');
});

test('target thread renders project-lead attribution for queued/delivered turns, check cards, and take-back guard', async ({ page }) => {
  const made = await make('/tmp/work/wheelchair', 'Target thread');
  const t1 = '2026-01-01T00:00:00.000Z';
  const t2 = '2026-01-01T00:01:00.000Z';
  const t3 = '2026-01-01T00:02:00.000Z';
  await ctx.timedTranscript(made.id, [
    ['human', '[wc:project-lead] delivered lead msg', t1],
    ['assistant', 'Got the lead message', t1],
    ['human', '[wc:project-lead] [card q1] picked: Option A', t2],
    ['assistant', 'Noted Option A', t2],
    ['human', '[wc:assistant] delivered asst msg', t3],
    ['assistant', 'Got the assistant message', t3],
  ]);
  await ctx.patch(made.id, (t) => {
    const queue = [
      { id: 'q-pl', source: 'user', at: '2030-01-01T00:00:00.000Z', text: '[wc:project-lead] queued lead msg' },
      { id: 'q-pl-press', source: 'card', at: '2030-01-01T00:00:01.000Z', text: '[wc:project-lead] [card q2] picked: Option B' },
      { id: 'q-user', source: 'user', at: '2030-01-01T00:00:02.000Z', text: 'ordinary queued msg' },
      { id: 'q-other-card', source: 'card', at: '2030-01-01T00:00:03.000Z', text: '[card q3] private card entry' },
      { id: 'q-assistant-card', source: 'card', at: '2030-01-01T00:00:04.000Z', text: '[wc:assistant] [card q4] picked: Option C' },
    ];
    t.sessions[0].queue = queue;
    t.queues = { [t.sessions[0].name]: queue };
    t.cards.push(
      { id: 'q1', kind: 'question', question: 'PL question?', options: [{ id: 'a', label: 'Option A', consequence: 'A' }], answered: true, answered_action: 'picked', answered_value: 'Option A', answered_by: 'project-lead', at: t1 },
      { id: 'check-pl', kind: 'check', update: 'PL check card', steps: [], answered: true, answered_by: 'project-lead', at: t2 },
      { id: 'check-asst', kind: 'check', update: 'Asst check card', steps: [], answered: true, answered_by: 'assistant', at: t3 },
    );
  });

  const chat = (await api(ctx, '/threads/' + made.id + '/chat')).body;
  expect(chat.thread.sessions.flatMap((s) => s.queue || []).find((q) => q.id === 'q-pl-press').source).toBe('card');
  await thread(page, made.id);
  const deliveredLead = page.locator('#chat .bubble.human:not(.pending)', { hasText: 'delivered lead msg' });
  await expect(deliveredLead.locator('.by-assistant')).toHaveText('From your project lead');
  const deliveredPress = page.locator('#chat .bubble.human:not(.pending)', { hasText: 'Picked Option A' });
  await expect(deliveredPress.locator('.by-assistant')).toHaveText('From your project lead');
  await expect(deliveredPress).toContainText('Your project lead: Picked Option A');
  const deliveredAsst = page.locator('#chat .bubble.human:not(.pending)', { hasText: 'delivered asst msg' });
  await expect(deliveredAsst.locator('.by-assistant')).toHaveText('From your assistant');

  const queuedPl = page.locator('#chat .bubble.human.pending', { hasText: 'queued lead msg' });
  await expect(queuedPl.locator('.by-assistant')).toHaveText('From your project lead');
  await expect(queuedPl.locator('.take-back')).toHaveCount(0);
  const queuedPlPress = page.locator('#chat .bubble.human.pending', { hasText: 'Picked Option B' });
  await expect(queuedPlPress.locator('.by-assistant')).toHaveText('From your project lead');
  await expect(queuedPlPress).toContainText('Your project lead: Picked Option B');
  await expect(queuedPlPress.locator('.bubble-actions button')).toHaveCount(0);

  const queuedUser = page.locator('#chat .bubble.human.pending', { hasText: 'ordinary queued msg' });
  await expect(queuedUser.locator('.take-back')).toHaveCount(1);
  const queuedAssistantPress = page.locator('#chat .bubble.human.pending', { hasText: 'Picked Option C' });
  await expect(queuedAssistantPress.locator('.by-assistant')).toHaveText('From your assistant');
  await expect(queuedAssistantPress).toContainText('Your assistant: Picked Option C');
  await expect(queuedAssistantPress.locator('.bubble-actions button')).toHaveCount(0);
  await expect(page.locator('#chat .bubble.human.pending')).toHaveText([
    /queued lead msg/, /Picked Option B/, /ordinary queued msg/, /Picked Option C/,
  ]);
  await expect(page.locator('#chat')).not.toContainText('private card entry');

  await expect(page.locator('#chat')).not.toContainText('[wc:project-lead]');
  await expect(page.locator('.card', { hasText: 'PL question?' }).locator('.answered-tag')).toContainText('by your project lead');
  await expect(page.locator('.card', { hasText: 'PL check card' })).toContainText('by your project lead');
  await expect(page.locator('.card', { hasText: 'Asst check card' })).toContainText('by your assistant');
});

// A message the hub accepted while its lead was down stays in the durable queue: the thread page
// and the pop-up each show it once through a reload, and once it is delivered it is the
// transcript's line alone.
test('an accepted queued message shows once on both surfaces through a reload and its delivery', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  ctx.machine.startOk = false;
  const text = 'queued through reload';

  await thread(page, id);
  await page.locator('#msg').fill(text);
  await page.locator('#send').click();
  await expect(page.locator('.bubble.human.pending', { hasText: text })).toHaveCount(1);
  await page.reload();
  await expect(page.locator('#dead')).toBeVisible();
  await expect(page.locator('.bubble.human', { hasText: text })).toHaveCount(1);
  await expect(page.locator('.bubble.human.pending', { hasText: text })).toHaveCount(1);

  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  let panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-pending', { hasText: text })).toHaveCount(1);
  await page.reload();
  await page.locator('.wc-asst-float').click();
  panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-pending', { hasText: text })).toHaveCount(1);
  await expect(panel.locator('.wc-asst-human', { hasText: text })).toHaveCount(1);

  // Delivery: the queue empties and the transcript carries the line.
  await ctx.timedTranscript(id, [['human', text, '2026-01-01T00:00:00.000Z'], ['assistant', 'Got it', '2026-01-01T00:00:01.000Z']]);
  await ctx.patch(id, (t) => { t.queues = {}; for (const s of t.sessions) s.queue = []; });
  await expect(panel.locator('.wc-asst-human', { hasText: text })).toHaveCount(1);
  await expect(panel.locator('.wc-asst-pending')).toHaveCount(0);
  await thread(page, id);
  await expect(page.locator('.bubble.human', { hasText: text })).toHaveCount(1);
  await expect(page.locator('.bubble.human.pending')).toHaveCount(0);
});

// The hub keeps the recovery error on the lead's record, so a reload shows it, Restart stays
// available, and a start that works clears it.
test('a recovery start error shows in the lead thread and the pop-up after a reload, with Restart', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  const message = 'recovery could not start the lead';
  await ctx.patch(id, (t) => {
    const queue = [{ id: 'w1', source: 'user', at: '2030-01-01T00:00:00.000Z', text: 'waiting for a lead' }];
    t.sessions.push({ name: `wc-${id}-lead`, role: 'lead', live: false, ready: false, status: 'failed', created_at: '2030-01-01T00:00:00.000Z', cli: 'claude', queue });
    t.queues = { [`wc-${id}-lead`]: queue };
    t.lead_start_error = { message, at: '2030-01-01T00:00:01.000Z' };
  });

  await thread(page, id);
  await page.reload();
  await expect(page.locator('#dead')).toContainText(message);
  await expect(page.locator('#dead').getByRole('button', { name: 'Restart lead' })).toBeVisible();
  await expect(page.locator('.bubble.human.pending', { hasText: 'waiting for a lead' })).toHaveCount(1);

  await thread(page, usage.id);
  await page.reload();
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-stopped')).toContainText(message);
  await expect(panel.getByRole('button', { name: 'Restart' })).toBeVisible();
  await panel.getByRole('button', { name: 'Restart' }).click();
  await expect(panel.locator('.wc-asst-stopped')).toBeHidden();
  expect((await api(ctx, `/threads/${id}/chat`)).body.thread.lead_start_error).toBeUndefined();
});

// A tab keeps the start error from its own failed send; when the hub then publishes a newer one
// (another surface, or the automatic recovery), the persisted one is what both surfaces show.
test('a newer published start error replaces a tab\'s own older one on the thread page and the pop-up', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  ctx.machine.startOk = false;
  const published = 'newer failure published by the hub';

  await thread(page, id);
  await page.locator('#msg').fill('first try');
  await page.locator('#send').click();
  await expect(page.locator('#dead .dead-error')).toContainText('Could not start the lead:');
  const older = (await page.locator('#dead .dead-error').textContent()).replace('Could not start the lead: ', '');
  expect(older).not.toContain(published);
  await ctx.patch(id, (t) => { t.lead_start_error = { message: published, at: '2030-01-01T00:00:05.000Z' }; });
  await expect(page.locator('#dead .dead-error')).toContainText(published, { timeout: 15000 });
  await expect(page.locator('#dead .dead-error')).not.toContainText(older);
  await page.reload();
  await expect(page.locator('#dead .dead-error')).toContainText(published);

  // The pop-up: its own failed send, then the hub's newer published error.
  await ctx.patch(id, (t) => { delete t.lead_start_error; for (const s of t.sessions) s.queue = []; t.queues = {}; });
  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await panel.locator('.wc-asst-input').fill('second try');
  await panel.getByRole('button', { name: 'Send' }).click();
  await expect(panel.locator('.wc-asst-stopped')).toContainText('Could not start the lead:');
  const popupOlder = (await panel.locator('.wc-asst-start-error').textContent()).replace('Could not start the lead: ', '');
  expect(popupOlder).not.toContain(published);
  await ctx.patch(id, (t) => { t.lead_start_error = { message: published, at: '2030-01-01T00:00:09.000Z' }; });
  await expect(panel.locator('.wc-asst-stopped')).toContainText(published, { timeout: 15000 });
  await expect(panel.locator('.wc-asst-stopped')).not.toContainText(popupOlder);
  await page.reload();
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel .wc-asst-stopped')).toContainText(published);
});

test('structured project-lead transcript files and literal trailers survive reload in both views', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);
  await page.route(`**/api/threads/${id}/chat*`, async (route) => {
    const headers = { ...route.request().headers() }; delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const body = await response.json();
    const items = [
      { type: 'human', at: '2026-01-02T00:00:00.000Z', text: 'literal\n\n[attached: /tmp/123-fake.txt]', attachments: [] },
      { type: 'human', at: '2026-01-03T00:00:00.000Z', text: 'with file', attachments: [{ file: '123-real.txt', name: 'real.txt' }] },
    ];
    if (body.page) body.page.rows.push(...items.map((item, i) => ({ key: 'fixture:' + i, item })));
    else body.items.push(...items);
    await route.fulfill({ response, json: body, headers: { 'content-type': 'application/json' } });
  });
  await thread(page, id);
  await expect(page.locator('#chat')).toContainText('[attached: /tmp/123-fake.txt]');
  await expect(page.locator('#chat a.sent-file', { hasText: 'real.txt' })).toHaveAttribute('href', `/wheelchair/api/threads/${id}/files/123-real.txt`);
  await page.reload();
  await expect(page.locator('#chat a.sent-file', { hasText: 'real.txt' })).toHaveCount(1);
  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-convo')).toContainText('[attached: /tmp/123-fake.txt]');
  await expect(page.locator('.wc-asst-convo a.wc-asst-file', { hasText: 'real.txt' })).toHaveAttribute('href', `/wheelchair/api/threads/${id}/files/123-real.txt`);
  await page.reload();
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-convo a.wc-asst-file', { hasText: 'real.txt' })).toHaveCount(1);
});

test('full project-lead chat sends file-only and text+files on live and not-started leads, preserving order and removal', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');

  let uploadSeq = 0;
  const uploadedPayloads = [];
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    uploadSeq++;
    const reqUrl = new URL(route.request().url());
    const name = reqUrl.searchParams.get('name') || `file-${uploadSeq}.txt`;
    const file = `${100 + uploadSeq}-${name}`;
    const ref = `ref-${uploadSeq}`;
    uploadedPayloads.push({ name, ref, file });
    await route.fulfill({ status: 200, json: { path: `/uploads/${file}`, ref, file, name } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    const body = route.request().postDataJSON();
    sentMessages.push(body);
    await route.fulfill({ status: 200, json: { ok: true, id: `msg-${sentMessages.length}`, at: new Date().toISOString() } });
  });

  // Not-started project lead: file-only send with ordering and removal.
  await thread(page, id);
  await expect(page.locator('#attach')).toBeVisible();
  await attachFiles(page, page.locator('#attach'), [
    { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('A') },
    { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('B') },
    { name: 'c.txt', mimeType: 'text/plain', buffer: Buffer.from('C') },
  ]);
  await expect(page.locator('.attachment-chip')).toHaveCount(3);
  await expect(page.locator('.attachment-chip')).toHaveText([/a\.txt/, /b\.txt/, /c\.txt/]);
  await page.getByRole('button', { name: 'Remove b.txt' }).click();
  await expect(page.locator('.attachment-chip')).toHaveCount(2);
  await expect(page.locator('.attachment-chip')).toHaveText([/a\.txt/, /c\.txt/]);

  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: '', attachment_refs: ['ref-1', 'ref-2'] });
  await expect(page.locator('.attachment-chip')).toHaveCount(0);

  // Same un-reloaded chat: send text+files after file-only no-op flush, preserving exact whitespace.
  await page.locator('#msg').fill('  follow up in same chat  ');
  await attachFiles(page, page.locator('#attach'), { name: 'same.txt', mimeType: 'text/plain', buffer: Buffer.from('S') });
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(2);
  expect(sentMessages[1]).toEqual({ text: '  follow up in same chat  ', attachment_refs: ['ref-3'] });
  await expect(page.locator('#msg')).toHaveValue('');
  await expect(page.locator('.attachment-chip')).toHaveCount(0);

  // Separately verify edited draft after a no-op flush persists across reload.
  await attachFiles(page, page.locator('#attach'), { name: 'noop.txt', mimeType: 'text/plain', buffer: Buffer.from('N') });
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(3);
  expect(sentMessages[2]).toEqual({ text: '', attachment_refs: ['ref-4'] });
  await page.locator('#msg').fill('persisted after no-op flush');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('persisted after no-op flush');
  await page.reload();
  await expect(page.locator('#msg')).toHaveValue('persisted after no-op flush');
  await page.locator('#msg').fill('');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('');

  // Live project lead: text + file and transcript reload.
  await seed(id, usage.id, []);
  await page.route(`**/api/threads/${id}/chat*`, async (route) => {
    const headers = { ...route.request().headers() }; delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const body = await response.json();
    if (sentMessages.length >= 4) {
      const item = { type: 'human', queue_id: 'msg-4', at: '2026-01-04T00:00:00.000Z', text: 'check this', attachments: [{ file: '105-d.txt', name: 'd.txt' }] };
      if (body.page) body.page.rows.push({ key: 'fixture:live', item });
      else body.items.push(item);
    }
    await route.fulfill({ response, json: body, headers: { 'content-type': 'application/json' } });
  });
  await page.reload();
  await page.locator('#msg').fill('check this');
  await attachFiles(page, page.locator('#attach'), { name: 'd.txt', mimeType: 'text/plain', buffer: Buffer.from('D') });
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(4);
  expect(sentMessages[3]).toEqual({ text: 'check this', attachment_refs: ['ref-5'] });
  await expect(page.locator('#msg')).toHaveValue('');
  await expect(page.locator('#chat a.sent-file', { hasText: 'd.txt' })).toHaveCount(1);
  await page.reload();
  await expect(page.locator('#chat a.sent-file', { hasText: 'd.txt' })).toHaveCount(1);
});

test('full project-lead chat preserves staged refs on upload and submission retry', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');

  const uploads = [];
  let failSecondUpload = true;
  let failFirstMessage = true;
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    const name = new URL(route.request().url()).searchParams.get('name');
    uploads.push(name);
    if (name === 'second.txt' && failSecondUpload) {
      failSecondUpload = false;
      await route.fulfill({ status: 500, json: { error: 'upload failed' } });
      return;
    }
    const idx = uploads.length;
    await route.fulfill({ status: 200, json: { path: `/uploads/${idx}-${name}`, ref: `ref-${name}`, file: `${idx}-${name}`, name } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    const body = route.request().postDataJSON();
    if (failFirstMessage) {
      failFirstMessage = false;
      await route.fulfill({ status: 500, json: { error: 'queue failed' } });
      return;
    }
    sentMessages.push(body);
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-retry', at: new Date().toISOString() } });
  });

  await thread(page, id);
  await page.locator('#msg').fill('retry me');
  await attachFiles(page, page.locator('#attach'), [
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('1') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('2') },
  ]);
  await page.locator('#send').click();
  await expect(page.locator('#error')).toContainText('Upload failed:');
  await expect(page.locator('#msg')).toHaveValue('retry me');
  await expect(page.locator('.attachment-chip')).toHaveCount(2);

  // Retry: first.txt is already staged as ref, only second.txt uploads, then /messages fails.
  await page.locator('#send').click();
  await expect(page.locator('#error')).toContainText('Message not sent:');
  await expect(page.locator('#msg')).toHaveValue('retry me');
  await expect(page.locator('.attachment-chip')).toHaveCount(2);

  // Second retry: neither file re-uploads, /messages succeeds.
  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(uploads).toEqual(['first.txt', 'second.txt', 'second.txt']);
  expect(sentMessages[0]).toEqual({ text: 'retry me', attachment_refs: ['ref-first.txt', 'ref-second.txt'] });
  await expect(page.locator('#msg')).toHaveValue('');
  await expect(page.locator('.attachment-chip')).toHaveCount(0);
});

test('full project-lead chat file-only take-back recovers lost response and resends without re-upload', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);
  const queuedItem = { id: 'q-file-1', text: '', source: 'user', at: '2026-01-05T00:00:00.000Z', attachments: [{ ref: 'ref-spec', file: '123-spec.txt', name: 'spec.txt' }] };
  await ctx.patch(id, (t) => {
    t.sessions[0].queue = [queuedItem];
    t.queues = { [t.sessions[0].name]: [queuedItem] };
  });

  let allowTakeBack = false;
  const takeBackCalls = [];
  let uploadCalls = 0;
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    uploadCalls++;
    await route.fulfill({ status: 200, json: { path: '/uploads/999-unexpected.txt', ref: 'unexpected', file: '999-unexpected.txt', name: 'unexpected.txt' } });
  });
  await page.route(`**/api/threads/${id}/take-back`, async (route) => {
    const body = route.request().postDataJSON();
    takeBackCalls.push(body);
    if (!body.ack && !allowTakeBack) {
      await route.abort();
      return;
    }
    if (body.ack) {
      await route.fulfill({ status: 200, json: { acknowledged: true } });
      return;
    }
    await ctx.patch(id, (t) => {
      t.sessions[0].queue = [];
      t.queues = { [t.sessions[0].name]: [] };
      t.taken_back = [{ id: queuedItem.id, at: queuedItem.at, taken_back_at: new Date().toISOString() }];
    });
    await route.fulfill({ status: 200, json: { taken_back: true, text: '', attachments: [{ ref: 'ref-spec', file: '123-spec.txt', name: 'spec.txt' }] } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-resent', at: new Date().toISOString() } });
  });

  await thread(page, id);
  await expect(page.locator('#chat .pending .take-back')).toBeVisible();
  await page.locator('#chat .pending .take-back').click();
  await expect(page.locator('#take-back-note')).toContainText(/checking/i);

  // Reload recovers the pending take-back, restores the chip, and ACKs.
  allowTakeBack = true;
  await page.reload();
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await expect(page.locator('.attachment-chip')).toContainText('spec.txt');
  await expect.poll(() => takeBackCalls.some((c) => c.id === 'q-file-1' && c.ack === true)).toBe(true);

  // Resend file-only without re-uploading.
  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: '', attachment_refs: ['ref-spec'] });
  expect(uploadCalls).toBe(0);
});

test('full project-lead chat migrates legacy draft on full-first load without premature overwrite', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await open(page, 'threads');
  await page.evaluate((tid) => {
    localStorage.setItem('wc-draft:thread:' + tid, 'legacy project lead draft');
  }, id);
  await thread(page, id);
  await expect(page.locator('#msg')).toBeEnabled();
  await expect(page.locator('#msg')).toHaveValue('legacy project lead draft');
  await page.evaluate((tid) => {
    localStorage.removeItem('wc-draft:thread:' + tid);
  }, id);
  await page.reload();
  await expect(page.locator('#msg')).toHaveValue('legacy project lead draft');
});

test('full project-lead chat preserves exact whitespace in messages and reconciles equivalent transcript receipt', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);

  let deliveredToTranscript = false;
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    const name = new URL(route.request().url()).searchParams.get('name') || 'note.txt';
    await route.fulfill({ status: 200, json: { path: `/uploads/101-${name}`, ref: 'ref-ws-1', file: `101-${name}`, name } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    deliveredToTranscript = true;
    await route.fulfill({ status: 200, json: { ok: true, at: '2026-01-06T00:00:00.000Z' } });
  });
  await page.route(`**/api/threads/${id}/chat*`, async (route) => {
    const headers = { ...route.request().headers() }; delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const body = await response.json();
    if (deliveredToTranscript) {
      const item = { type: 'human', at: '2026-01-06T00:00:01.000Z', text: 'exact edge spaces', attachments: [{ file: '101-note.txt', name: 'note.txt' }] };
      if (body.page) body.page.rows.push({ key: 'fixture:ws', item });
      else body.items.push(item);
    }
    await route.fulfill({ response, json: body, headers: { 'content-type': 'application/json' } });
  });

  await thread(page, id);
  await page.locator('#msg').fill('   ');
  await page.locator('#send').click();
  expect(sentMessages).toHaveLength(0);

  await page.locator('#msg').fill('  exact edge spaces  ');
  await attachFiles(page, page.locator('#attach'), { name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('ws') });
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: '  exact edge spaces  ', attachment_refs: ['ref-ws-1'] });

  // Equivalent trimmed transcript item reconciles the pending bubble cleanly without duplication.
  await expect(page.locator('#chat .bubble.human.pending')).toHaveCount(0);
  await expect(page.locator('#chat .bubble.human', { hasText: 'exact edge spaces' })).toHaveCount(1);
});

test('full project-lead chat leaves file retryable when 2xx upload response lacks ref, file, or name', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');

  let attempt = 0;
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    attempt++;
    const name = new URL(route.request().url()).searchParams.get('name') || 'incomplete.txt';
    if (attempt === 1) {
      await route.fulfill({ status: 200, json: { path: `/uploads/1-${name}`, ref: 'ref-only' } });
      return;
    }
    await route.fulfill({ status: 200, json: { path: `/uploads/2-${name}`, ref: 'ref-complete', file: `2-${name}`, name } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-complete', at: new Date().toISOString() } });
  });

  await thread(page, id);
  await page.locator('#msg').fill('retry incomplete');
  await attachFiles(page, page.locator('#attach'), { name: 'incomplete.txt', mimeType: 'text/plain', buffer: Buffer.from('inc') });
  await page.locator('#send').click();
  await expect(page.locator('#error')).toContainText('Upload failed:');
  await expect(page.locator('.attachment-chip .attachment-status.failed')).toHaveText('Failed');
  expect(sentMessages).toHaveLength(0);

  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(attempt).toBe(2);
  expect(sentMessages[0]).toEqual({ text: 'retry incomplete', attachment_refs: ['ref-complete'] });
});

test('full project-lead chat refreshes when Send flush changes payload and keeps dirty edits across metadata signals', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');

  const sentMessages = [];
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-flush-check', at: new Date().toISOString() } });
  });

  await thread(page, id);
  await page.locator('#msg').fill('base');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('base');

  // Metadata-only subscriber callback must not clobber an un-flushed dirty edit.
  await page.evaluate(async (tid) => {
    const msg = document.getElementById('msg');
    msg.value = 'dirty base';
    const other = WCProjectLeadDraft.open(tid);
    await other.pending('meta-only-id');
    await other.close();
  }, id);
  await expect(page.locator('#msg')).toHaveValue('dirty base');
  await page.locator('#msg').fill('base');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('base');

  // Concurrent edit in another view merges during Send's flush: must refresh and require another press.
  await page.evaluate(async (tid) => {
    const other = WCProjectLeadDraft.open(tid);
    await other.edit('base', 'base!');
    await other.close();
    document.getElementById('msg').value = 'my base';
    document.getElementById('composer').requestSubmit();
  }, id);

  await expect(page.locator('#take-back-note')).toContainText(/Draft changed/i);
  await expect(page.locator('#msg')).toHaveValue('my base!');
  expect(sentMessages).toHaveLength(0);

  await page.locator('#send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: 'my base!' });
});

test('full project-lead chat keeps entry removed in another view during upload in admitted send capture', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');

  let releaseFirst;
  let markFirstStarted;
  const firstUploadStarted = new Promise((resolve) => { markFirstStarted = resolve; });
  const firstUploadGate = new Promise((resolve) => { releaseFirst = resolve; });
  const sentMessages = [];

  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    const name = new URL(route.request().url()).searchParams.get('name');
    if (name === 'first.txt') {
      markFirstStarted();
      await firstUploadGate;
    }
    await route.fulfill({ status: 200, json: { path: `/uploads/1-${name}`, ref: `ref-${name}`, file: `1-${name}`, name } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-removed-in-flight', at: new Date().toISOString() } });
  });

  await thread(page, id);
  await attachFiles(page, page.locator('#attach'), [
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('1') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('2') },
  ]);
  await expect(page.locator('.attachment-chip')).toHaveCount(2);

  await page.locator('#send').click();
  await firstUploadStarted;

  // Remove first.txt and add third.txt from another handle while first.txt upload is in flight.
  await page.evaluate(async (tid) => {
    const other = WCProjectLeadDraft.open(tid);
    const snap = await other.read();
    const first = snap.entries.find((e) => e.file && e.file.name === 'first.txt');
    if (!first) throw new Error('expected first.txt in draft');
    await other.remove(first.id);
    await other.add({ id: 'third-id', file: new File(['3'], 'third.txt', { type: 'text/plain' }) });
    await other.close();
  }, id);

  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.entries.map((e) => e.file && e.file.name);
  }, id)).toEqual(['second.txt', 'third.txt']);

  releaseFirst();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: '', attachment_refs: ['ref-first.txt', 'ref-second.txt'] });

  // Removed entry stays out of draft; newer third.txt remains in draft.
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await expect(page.locator('.attachment-chip')).toHaveText([/third\.txt/]);
});

test('popup project-lead sends file-only and text+files on not-started and live leads, with ordering, removal, retry, and transcript reload', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');

  let uploadSeq = 0;
  let failRetryUpload = true;
  let failFirstMessage = true;
  const uploadedNames = [];
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    uploadSeq++;
    const name = new URL(route.request().url()).searchParams.get('name') || `file-${uploadSeq}.txt`;
    uploadedNames.push(name);
    if (name === 'retry.txt' && failRetryUpload) {
      failRetryUpload = false;
      await route.fulfill({ status: 200, json: { path: `/uploads/${uploadSeq}-${name}`, ref: 'incomplete-only' } });
      return;
    }
    const file = `${100 + uploadSeq}-${name}`;
    const ref = `ref-${uploadSeq}`;
    await route.fulfill({ status: 200, json: { path: `/uploads/${file}`, ref, file, name } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    const body = route.request().postDataJSON();
    if (body.text === 'new text after file-only' && failFirstMessage) {
      failFirstMessage = false;
      await route.fulfill({ status: 500, json: { error: 'queue failed' } });
      return;
    }
    sentMessages.push(body);
    await route.fulfill({ status: 200, json: { ok: true, id: `msg-pop-${sentMessages.length}`, at: new Date().toISOString() } });
  });

  // Not-started lead in popup: file-only send with ordering and removal.
  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-attach')).toBeVisible();
  await attachFiles(page, panel.locator('.wc-asst-attach'), [
    { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('A') },
    { name: 'b.txt', mimeType: 'text/plain', buffer: Buffer.from('B') },
    { name: 'c.txt', mimeType: 'text/plain', buffer: Buffer.from('C') },
  ]);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(3);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveText([/a\.txt/, /b\.txt/, /c\.txt/]);
  await panel.getByRole('button', { name: 'Remove b.txt' }).click();
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(2);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveText([/a\.txt/, /c\.txt/]);

  await panel.locator('.wc-asst-send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: '', attachment_refs: ['ref-1', 'ref-2'] });
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(0);

  // Without reload: type new text after file-only send (catches cached no-op draft flush).
  await panel.locator('.wc-asst-input').fill('new text after file-only');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('new text after file-only');

  // Upload incomplete-2xx retry then /messages retry without re-uploading staged file.
  await attachFiles(page, panel.locator('.wc-asst-attach'), { name: 'retry.txt', mimeType: 'text/plain', buffer: Buffer.from('R') });
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
  await panel.locator('.wc-asst-send').click();
  await expect(panel.locator('.wc-asst-error')).toContainText('Upload failed:');
  await expect(panel.locator('.wc-asst-attachments .attachment-status.failed')).toHaveText('Failed');

  await panel.locator('.wc-asst-send').click();
  await expect(panel.locator('.wc-asst-error')).toContainText('Message not sent:');
  await expect(panel.locator('.wc-asst-input')).toHaveValue('new text after file-only');

  await panel.locator('.wc-asst-send').click();
  await expect.poll(() => sentMessages.length).toBe(2);
  expect(uploadedNames).toEqual(['a.txt', 'c.txt', 'retry.txt', 'retry.txt']);
  expect(sentMessages[1]).toEqual({ text: 'new text after file-only', attachment_refs: ['ref-4'] });
  await expect(panel.locator('.wc-asst-input')).toHaveValue('');
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(0);

  // Live project lead in popup: text+file and transcript link survives reload in popup and full chat.
  await seed(id, usage.id, []);
  await page.route(`**/api/threads/${id}/chat*`, async (route) => {
    const headers = { ...route.request().headers() }; delete headers['if-none-match'];
    const response = await route.fetch({ headers });
    const body = await response.json();
    if (sentMessages.length >= 3) {
      const item = { type: 'human', queue_id: 'msg-pop-3', at: '2026-01-04T00:00:00.000Z', text: 'live popup check', attachments: [{ file: '105-live.txt', name: 'live.txt' }] };
      if (body.page) body.page.rows.push({ key: 'fixture:pop-live', item });
      else body.items.push(item);
    }
    await route.fulfill({ response, json: body, headers: { 'content-type': 'application/json' } });
  });
  await page.reload();
  await page.locator('.wc-asst-float').click();
  await panel.locator('.wc-asst-input').fill('live popup check');
  await attachFiles(page, panel.locator('.wc-asst-attach'), { name: 'live.txt', mimeType: 'text/plain', buffer: Buffer.from('L') });
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
  if (process.env.WC_POPUP_SHOT) {
    await panel.screenshot({ path: process.env.WC_POPUP_SHOT });
  }
  await panel.locator('.wc-asst-send').click();
  await expect.poll(() => sentMessages.length).toBe(3);
  expect(sentMessages[2]).toEqual({ text: 'live popup check', attachment_refs: ['ref-5'] });
  await expect(panel.locator('.wc-asst-convo a.wc-asst-file', { hasText: 'live.txt' })).toHaveCount(1);
  await page.reload();
  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-convo a.wc-asst-file', { hasText: 'live.txt' })).toHaveCount(1);
  await thread(page, id);
  await expect(page.locator('#chat a.sent-file', { hasText: 'live.txt' })).toHaveCount(1);
});

test('popup file-only take-back recovers lost response without duplicates, resends without re-upload, and triggers stale conflict in full chat', async ({ page, context }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);
  const queuedItem = { id: 'q-pop-1', text: '', source: 'user', at: '2026-01-05T00:00:00.000Z', attachments: [{ ref: 'ref-pop', file: '123-pop.txt', name: 'pop.txt' }] };
  await ctx.patch(id, (t) => {
    t.sessions[0].queue = [queuedItem];
    t.queues = { [t.sessions[0].name]: [queuedItem] };
  });

  let allowTakeBack = false;
  const takeBackCalls = [];
  let uploadCalls = 0;
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    uploadCalls++;
    await route.fulfill({ status: 200, json: { path: '/uploads/999-unexpected.txt', ref: 'unexpected', file: '999-unexpected.txt', name: 'unexpected.txt' } });
  });
  await page.route(`**/api/threads/${id}/take-back`, async (route) => {
    const body = route.request().postDataJSON();
    takeBackCalls.push(body);
    if (!body.ack && !allowTakeBack) {
      await route.abort();
      return;
    }
    if (body.ack) {
      await route.fulfill({ status: 200, json: { acknowledged: true } });
      return;
    }
    await ctx.patch(id, (t) => {
      t.sessions[0].queue = [];
      t.queues = { [t.sessions[0].name]: [] };
      t.taken_back = [{ id: queuedItem.id, at: queuedItem.at, taken_back_at: new Date().toISOString() }];
    });
    await route.fulfill({ status: 200, json: { taken_back: true, text: '', attachments: [{ ref: 'ref-pop', file: '123-pop.txt', name: 'pop.txt' }] } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-pop-resent', at: new Date().toISOString() } });
  });

  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-take-back')).toBeVisible();
  await panel.locator('.wc-asst-take-back').click();
  await expect(panel.locator('.wc-asst-take-back-note')).toContainText(/checking/i);

  // Reload recovers pending take-back once and ACKs; another reload does not duplicate.
  allowTakeBack = true;
  await page.reload();
  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toContainText('pop.txt');
  await expect.poll(() => takeBackCalls.some((c) => c.id === 'q-pop-1' && c.ack === true)).toBe(true);

  await page.reload();
  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);

  // Resend file-only from popup without re-upload.
  await panel.locator('.wc-asst-send').click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: '', attachment_refs: ['ref-pop'] });
  expect(uploadCalls).toBe(0);

  // Stale full-chat edit after popup recovery/ACK surfaces conflict in full chat.
  const queuedItem2 = { id: 'q-pop-2', text: 'recovered from popup', source: 'user', at: '2026-01-05T00:01:00.000Z', attachments: [{ ref: 'ref-pop2', file: '124-pop2.txt', name: 'pop2.txt' }] };
  await ctx.patch(id, (t) => {
    t.sessions[0].queue = [queuedItem2];
    t.queues = { [t.sessions[0].name]: [queuedItem2] };
  });
  await thread(page, id);
  await expect(page.locator('#msg')).toBeEnabled();

  const popupTab = await context.newPage();
  try {
    await popupTab.route(`**/api/threads/${id}/take-back`, async (route) => {
      const body = route.request().postDataJSON();
      if (body.ack) {
        await route.fulfill({ status: 200, json: { acknowledged: true } });
        return;
      }
      await ctx.patch(id, (t) => {
        t.sessions[0].queue = [];
        t.queues = { [t.sessions[0].name]: [] };
        t.taken_back = [...(t.taken_back || []), { id: queuedItem2.id, at: queuedItem2.at, taken_back_at: new Date().toISOString() }];
      });
      await route.fulfill({ status: 200, json: { taken_back: true, text: 'recovered from popup', attachments: [{ ref: 'ref-pop2', file: '124-pop2.txt', name: 'pop2.txt' }] } });
    });
    await thread(popupTab, usage.id);
    await popupTab.locator('.wc-asst-float').click();
    await popupTab.locator('.wc-asst-panel .wc-asst-take-back').click();
    await expect(popupTab.locator('.wc-asst-panel .wc-asst-input')).toHaveValue('recovered from popup');

    // Simulate a stale edit in full chat relative to '' before full chat applied the recovery.
    await page.evaluate(async (tid) => {
      const store = WCProjectLeadDraft.open(tid);
      await store.edit('', 'stale full edit');
      await store.close();
    }, id);
    await expect(page.locator('#composer-conflict-warn')).toBeVisible();
    await expect(page.locator('#composer-conflict-warn')).toContainText('recovered from popup');
    await expect(page.locator('#composer-conflict-warn')).toContainText('stale full edit');
    await expect(page.locator('#send')).toBeDisabled();
    await expect(page.locator('.attachment-chip')).toContainText('pop2.txt');
    // Hold the exact visible button while another store commits a recovery, then press it
    // before the queued notification can redraw the choice.
    await page.evaluate(async (tid) => {
      const choice = [...document.querySelectorAll('#composer-conflict-warn button')].find(b => b.textContent === 'Use other version');
      const store = WCProjectLeadDraft.open(tid);
      await store.restore('race-id', 'racing body', [{ id: 'race-file', ref: { ref: 'race-ref', file: 'race.txt', name: 'race.txt' } }]);
      choice.click();
      await store.close();
    }, id);
    await expect(page.locator('#composer-conflict-warn')).toContainText('racing body');
    const preserved = await page.evaluate(async tid => { const store = WCProjectLeadDraft.open(tid); const snap = await store.read(); await store.close(); return snap; }, id);
    expect(preserved.text).toContain('racing body');
    expect(preserved.entries.map(e => e.id)).toContain('race-file');
    expect(preserved.restored['race-id']).toEqual({ ack: false });
    await page.locator('#composer-conflict-warn button', { hasText: 'Combine both' }).click();
    await expect(page.locator('#composer-conflict-warn')).toHaveCount(0);
    await expect(page.locator('#msg')).toHaveValue(/racing body[\s\S]*stale full edit/);
  } finally {
    await popupTab.unrouteAll({ behavior: 'ignoreErrors' });
    await popupTab.close();
  }
});

test('popup concurrent send preserves newer draft and stale Send after removal elsewhere requires a new press', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');

  let releaseSecond;
  let markSecondStarted;
  const secondUploadStarted = new Promise((resolve) => { markSecondStarted = resolve; });
  const secondUploadGate = new Promise((resolve) => { releaseSecond = resolve; });
  const sentMessages = [];

  await page.route(`**/api/threads/${id}/uploads*`, async (route) => {
    const name = new URL(route.request().url()).searchParams.get('name');
    if (name === 'second.txt') {
      markSecondStarted();
      await secondUploadGate;
    }
    await route.fulfill({ status: 200, json: { path: `/uploads/1-${name}`, ref: `ref-${name}`, file: `1-${name}`, name } });
  });
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-pop-concurrent', at: new Date().toISOString() } });
  });

  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await panel.locator('.wc-asst-input').fill('draft v1');
  await attachFiles(page, panel.locator('.wc-asst-attach'), [
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('1') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('2') },
  ]);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(2);

  // Remove first.txt in another handle and immediately trigger Send in popup: must refresh and require a new press.
  await page.evaluate(async (tid) => {
    const other = WCProjectLeadDraft.open(tid);
    const snap = await other.read();
    const first = snap.entries.find((e) => e.file && e.file.name === 'first.txt');
    if (!first) throw new Error('expected first.txt');
    await other.remove(first.id);
    await other.close();
    document.querySelector('.wc-asst-compose').requestSubmit();
  }, id);

  await expect(panel.locator('.wc-asst-take-back-note')).toContainText(/Draft changed/i);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveText([/second\.txt/]);
  expect(sentMessages).toHaveLength(0);

  // Press Send again; while second.txt upload is in flight, another view adds third.txt and edits text.
  await panel.locator('.wc-asst-send').click();
  await secondUploadStarted;

  await page.evaluate(async (tid) => {
    const other = WCProjectLeadDraft.open(tid);
    await other.edit('draft v1', 'draft v1 + newer');
    await other.add({ id: 'pop-third-id', file: new File(['3'], 'third.txt', { type: 'text/plain' }) });
    await other.close();
  }, id);

  releaseSecond();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: 'draft v1', attachment_refs: ['ref-second.txt'] });
  await expect(panel.locator('.wc-asst-input')).toHaveValue('draft v1 + newer');
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveText([/third\.txt/]);
});

test('personal assistant popup keeps distinct permissive flow without attachment controls', async ({ page }) => {
  await settings({ project_leads: 'on', assistant: 'on' });
  const asstId = await assistantId();
  await open(page, 'threads');
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-attach')).toBeHidden();

  const req = posted(page, asstId);
  await panel.locator('.wc-asst-input').fill('hello assistant');
  await panel.locator('.wc-asst-send').click();
  const body = (await req).postDataJSON();
  expect(body).toEqual({ text: 'hello assistant' });
});

test('C1: legacy paused draft opened in popup first retains safe live edit and disabled Send in full chat until resolved', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);

  const safeBase = 'First context [credential removed] before pause';
  const safeLive = 'safe live edit';
  const sentMessages = [];
  await page.route(`**/api/threads/${id}/messages`, async (route) => {
    sentMessages.push(route.request().postDataJSON());
    await route.fulfill({ status: 200, json: { ok: true, id: 'msg-c1', at: new Date().toISOString() } });
  });

  // Seed legacy paused draft before opening either chat.
  await open(page, 'threads');
  await page.evaluate(({ tid, base, live }) => {
    localStorage.setItem('wc-draft:thread:' + tid, base + '\n\n' + live);
    localStorage.setItem('wc-draft-paused:thread:' + tid, JSON.stringify({ base, live }));
  }, { tid: id, base: safeBase, live: safeLive });

  // Open lead popup first on an ordinary project page and wait for migration to commit; do not resolve pause there.
  await thread(page, usage.id);
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  await expect(panel.locator('.wc-asst-input')).toHaveValue(safeLive);
  await expect(panel.locator('.wc-asst-cred-warn')).toBeVisible();
  await expect(panel.locator('.wc-asst-send')).toBeDisabled();
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.paused;
  }, id)).toEqual({ base: safeBase, live: safeLive });

  // Navigate the same browser storage to full chat; safe live edit survives, pause warning visible, Send disabled.
  await thread(page, id);
  const msg = page.locator('#msg');
  const sendBtn = page.locator('#send');
  const credWarn = page.locator('#composer-cred-warn');
  await expect(msg).toHaveValue(safeLive);
  await expect(credWarn).toBeVisible();
  await expect(sendBtn).toBeDisabled();

  // Neither Enter nor click/submit can queue anything while paused.
  await msg.press('Enter');
  await page.evaluate(() => {
    document.getElementById('send').click();
    document.getElementById('composer').requestSubmit();
  });
  expect(sentMessages).toHaveLength(0);

  // Use the named resolve action while retaining intended safe text, then submit.
  await credWarn.getByRole('button', { name: 'Request private entry' }).click();
  await expect(credWarn).toBeHidden();
  await expect(sendBtn).toBeEnabled();
  const expectedResolved = `${safeBase}\n\n${safeLive}\n\nPlease request private entry for this tool.`;
  await expect(msg).toHaveValue(expectedResolved);

  await sendBtn.click();
  await expect.poll(() => sentMessages.length).toBe(1);
  expect(sentMessages[0]).toEqual({ text: expectedResolved });
});

test('full project-lead chat recovers lost take-back on same document without reload after empty initialization', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);

  // Load with an empty pending/restored list first so reconcilePlPending runs its empty path.
  await thread(page, id);
  await expect(page.locator('#msg')).toBeEnabled();

  const queuedItem = {
    id: 'q-same-doc-full',
    text: 'same doc body',
    source: 'user',
    at: '2026-01-05T00:02:00.000Z',
    attachments: [{ ref: 'ref-same-doc', file: '125-same-doc.txt', name: 'same-doc.txt' }],
  };
  await ctx.patch(id, (t) => {
    t.sessions[0].queue = [queuedItem];
    t.queues = { [t.sessions[0].name]: [queuedItem] };
  });

  let dropFirstTakeBack = true;
  const takeBackCalls = [];
  await page.route(`**/api/threads/${id}/take-back`, async (route) => {
    const body = route.request().postDataJSON();
    takeBackCalls.push(body);
    if (!body.ack && dropFirstTakeBack) {
      dropFirstTakeBack = false;
      await route.abort();
      return;
    }
    if (body.ack) {
      await route.fulfill({ status: 200, json: { acknowledged: true } });
      return;
    }
    await ctx.patch(id, (t) => {
      t.sessions[0].queue = [];
      t.queues = { [t.sessions[0].name]: [] };
      t.taken_back = [{ id: queuedItem.id, at: queuedItem.at, taken_back_at: new Date().toISOString() }];
    });
    await route.fulfill({
      status: 200,
      json: { taken_back: true, text: 'same doc body', attachments: [{ ref: 'ref-same-doc', file: '125-same-doc.txt', name: 'same-doc.txt' }] },
    });
  });

  // Wait for the queued item to appear via polling without reloading, then take back and lose first response.
  await expect(page.locator('#chat .pending .take-back')).toBeVisible();
  await page.locator('#chat .pending .take-back').click();

  // Polling in the same document recovers once and ACKs cleanly without reload.
  await expect(page.locator('#msg')).toHaveValue('same doc body');
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await expect(page.locator('.attachment-chip')).toContainText('same-doc.txt');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap;
  }, id)).toMatchObject({
    text: 'same doc body',
    pending: [],
    restored: { 'q-same-doc-full': { ack: true } },
  });
  expect(takeBackCalls.filter((c) => c.id === 'q-same-doc-full' && !c.ack)).toHaveLength(2);
  expect(takeBackCalls.filter((c) => c.id === 'q-same-doc-full' && c.ack === true)).toHaveLength(1);
});

test('popup recovers lost take-back and another view un-ACKed restore on reopen without reload', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);

  // Initialize popup with empty pending/restored first.
  await thread(page, usage.id);
  const panel = page.locator('.wc-asst-panel');
  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-input')).toBeEnabled();

  const queuedItem = {
    id: 'q-pop-same-doc',
    text: 'reopened body',
    source: 'user',
    at: '2026-01-05T00:03:00.000Z',
    attachments: [{ ref: 'ref-reopen', file: '126-reopen.txt', name: 'reopen.txt' }],
  };
  await ctx.patch(id, (t) => {
    t.sessions[0].queue = [queuedItem];
    t.queues = { [t.sessions[0].name]: [queuedItem] };
  });

  let allowRecover = false;
  const takeBackCalls = [];
  await page.route(`**/api/threads/${id}/take-back`, async (route) => {
    const body = route.request().postDataJSON();
    takeBackCalls.push(body);
    if (!body.ack && !allowRecover) {
      await route.abort();
      return;
    }
    if (body.ack) {
      await route.fulfill({ status: 200, json: { acknowledged: true } });
      return;
    }
    await ctx.patch(id, (t) => {
      t.sessions[0].queue = [];
      t.queues = { [t.sessions[0].name]: [] };
      t.taken_back = [{ id: queuedItem.id, at: queuedItem.at, taken_back_at: new Date().toISOString() }];
    });
    await route.fulfill({
      status: 200,
      json: { taken_back: true, text: 'reopened body', attachments: [{ ref: 'ref-reopen', file: '126-reopen.txt', name: 'reopen.txt' }] },
    });
  });

  await expect(panel.locator('.wc-asst-take-back')).toBeVisible();
  await panel.locator('.wc-asst-take-back').click();
  await expect(panel.locator('.wc-asst-take-back-note')).toContainText(/checking/i);

  // Close popup, allow recovery, and reopen without reload: one durable restore and ACK.
  await panel.locator('.wc-asst-close').click();
  allowRecover = true;
  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-input')).toHaveValue('reopened body');
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toContainText('reopen.txt');
  await expect.poll(() => takeBackCalls.filter((c) => c.id === 'q-pop-same-doc' && c.ack === true).length).toBe(1);
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap;
  }, id)).toMatchObject({
    text: 'reopened body',
    pending: [],
    restored: { 'q-pop-same-doc': { ack: true } },
  });

  // Clear draft, shut popup, record an un-ACKed restore from another handle, and reopen without reload.
  await panel.locator('.wc-asst-close').click();
  await page.evaluate(async (tid) => {
    const other = WCProjectLeadDraft.open(tid);
    const snap = await other.read();
    for (const e of snap.entries) await other.remove(e.id);
    await other.reconcile('', { expected: await other.read() });
    await other.restore('q-other-view', 'from other view', [{
      id: 'other-att-1',
      ref: { ref: 'ref-other', file: '127-other.txt', name: 'other.txt' },
    }]);
    await other.close();
  }, id);

  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-input')).toHaveValue('from other view');
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toContainText('other.txt');
  await expect.poll(() => takeBackCalls.filter((c) => c.id === 'q-other-view' && c.ack === true).length).toBe(1);
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.restored['q-other-view'];
  }, id)).toEqual({ ack: true });
});

test('failed take-back ACK (409 fence and missing acknowledged:true) retries until acknowledged:true settles', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);

  // Full chat: first ACK returns 409 fence, second returns 200 without acknowledged:true, third returns acknowledged:true.
  const fullItem = {
    id: 'q-ack-full',
    text: 'ack retry full',
    source: 'user',
    at: '2026-01-05T00:04:00.000Z',
    attachments: [{ ref: 'ref-ack-f', file: '128-ack-f.txt', name: 'ack-f.txt' }],
  };
  await ctx.patch(id, (t) => {
    t.sessions[0].queue = [fullItem];
    t.queues = { [t.sessions[0].name]: [fullItem] };
  });

  let fullAckAttempt = 0;
  let allowPopAck = false;
  const fullAckCalls = [];
  const popAckCalls = [];
  await page.route(`**/api/threads/${id}/take-back`, async (route) => {
    const body = route.request().postDataJSON();
    if (body.id === 'q-ack-full' && body.ack) {
      fullAckAttempt++;
      fullAckCalls.push(fullAckAttempt);
      if (fullAckAttempt === 1) {
        await route.fulfill({ status: 409, json: { error: 'terminal input is being reconciled' } });
        return;
      }
      if (fullAckAttempt === 2) {
        await route.fulfill({ status: 200, json: { ok: true } });
        return;
      }
      await route.fulfill({ status: 200, json: { acknowledged: true } });
      return;
    }
    if (body.id === 'q-ack-pop' && body.ack) {
      popAckCalls.push(allowPopAck ? 'allow' : 'fence');
      if (!allowPopAck) {
        await route.fulfill({ status: 409, json: { error: 'temporary fence' } });
        return;
      }
      await route.fulfill({ status: 200, json: { acknowledged: true } });
      return;
    }
    await ctx.patch(id, (t) => {
      t.sessions[0].queue = [];
      t.queues = { [t.sessions[0].name]: [] };
      t.taken_back = [...(t.taken_back || []), { id: body.id, at: new Date().toISOString(), taken_back_at: new Date().toISOString() }];
    });
    if (body.id === 'q-ack-full') {
      await route.fulfill({ status: 200, json: { taken_back: true, text: 'ack retry full', attachments: [{ ref: 'ref-ack-f', file: '128-ack-f.txt', name: 'ack-f.txt' }] } });
      return;
    }
    await route.fulfill({ status: 200, json: { taken_back: true, text: 'ack retry pop', attachments: [{ ref: 'ref-ack-p', file: '129-ack-p.txt', name: 'ack-p.txt' }] } });
  });

  await thread(page, id);
  await page.locator('#chat .pending .take-back').click();
  await expect(page.locator('#msg')).toHaveValue('ack retry full');
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  // Attempt 1 (409) and attempt 2 (200 without acknowledged:true) must leave ack:false before attempt 3 settles.
  await expect.poll(() => fullAckCalls.length).toBeGreaterThanOrEqual(2);
  if (fullAckCalls.length === 2) {
    const snapBeforeSettle = await page.evaluate(async (tid) => {
      const store = WCProjectLeadDraft.open(tid);
      const snap = await store.read();
      await store.close();
      return snap.restored['q-ack-full'];
    }, id);
    expect(snapBeforeSettle).toEqual({ ack: false });
  }
  await expect.poll(() => fullAckCalls.length).toBe(3);
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.restored['q-ack-full'];
  }, id)).toEqual({ ack: true });
  // Next poll must not repeat settled ACK.
  await page.waitForResponse((r) => isChatPoll(r.url()));
  expect(fullAckCalls).toEqual([1, 2, 3]);

  // Popup: clear draft, take back queued message with 409 ACK then retry on reopen without reload.
  await page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    for (const e of snap.entries) await store.remove(e.id);
    await store.reconcile('', { expected: await store.read() });
    await store.close();
  }, id);
  const popItem = {
    id: 'q-ack-pop',
    text: 'ack retry pop',
    source: 'user',
    at: '2026-01-05T00:05:00.000Z',
    attachments: [{ ref: 'ref-ack-p', file: '129-ack-p.txt', name: 'ack-p.txt' }],
  };
  await ctx.patch(id, (t) => {
    t.sessions[0].queue = [popItem];
    t.queues = { [t.sessions[0].name]: [popItem] };
  });
  await thread(page, usage.id);
  const panel = page.locator('.wc-asst-panel');
  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-take-back')).toBeVisible();
  await panel.locator('.wc-asst-take-back').click();
  await expect(panel.locator('.wc-asst-input')).toHaveValue('ack retry pop');
  await expect.poll(() => popAckCalls.length).toBeGreaterThanOrEqual(1);
  const popSnapBeforeSettle = await page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.restored['q-ack-pop'];
  }, id);
  expect(popSnapBeforeSettle).toEqual({ ack: false });
  await panel.locator('.wc-asst-close').click();
  allowPopAck = true;
  await page.locator('.wc-asst-float').click();
  await expect.poll(() => popAckCalls.includes('allow')).toBe(true);
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.restored['q-ack-pop'];
  }, id)).toEqual({ ack: true });
  await expect(panel.locator('.wc-asst-input')).toHaveValue('ack retry pop');
  await expect(panel.locator('.wc-asst-attachments .attachment-chip')).toHaveCount(1);
});

test('bfcache pagehide and pageshow reopens draft controller cleanly in full chat and popup', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);

  // Full chat bfcache lifecycle.
  await thread(page, id);
  await expect(page.locator('#msg')).toBeEnabled();
  await page.locator('#msg').fill('before bfcache full');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('before bfcache full');
  await page.evaluate(async (tid) => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    const other = WCProjectLeadDraft.open(tid);
    await other.edit('before bfcache full', 'away bfcache full');
    await other.close();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }, id);
  await expect(page.locator('#msg')).toBeEnabled();
  await expect(page.locator('#msg')).toHaveValue('away bfcache full');
  await page.locator('#msg').fill('after bfcache full');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('after bfcache full');

  // Popup bfcache lifecycle.
  await thread(page, usage.id);
  const panel = page.locator('.wc-asst-panel');
  await page.locator('.wc-asst-float').click();
  await expect(panel.locator('.wc-asst-input')).toBeEnabled();
  await page.evaluate(async (tid) => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    const other = WCProjectLeadDraft.open(tid);
    await other.edit('after bfcache full', 'away bfcache popup');
    await other.close();
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  }, id);
  await expect(panel.locator('.wc-asst-input')).toBeEnabled();
  await expect(panel.locator('.wc-asst-input')).toHaveValue('away bfcache popup');
  await panel.locator('.wc-asst-input').fill('after bfcache popup');
  await expect.poll(async () => page.evaluate(async (tid) => {
    const store = WCProjectLeadDraft.open(tid);
    const snap = await store.read();
    await store.close();
    return snap.text;
  }, id)).toBe('after bfcache popup');
});

test('popup exact delivered text survives reload in both views', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  const name = await seed(id, usage.id, [['assistant', 'Received', '2026-01-01T00:00:02.000Z']]);
  const body = '  exact delivered body\nsecond line  \n';
  // Seed the durable sent record used by the real chat projection, rather than mocking /chat.
  await ctx.patch(id, (t) => { t.sent = [{
    to: name, source: 'user', at: '2026-01-01T00:00:01.000Z',
    queue_id: 'q-exact', submit_id: 's-exact', text: body, raw_text: body,
    attachments: [{ ref: 'r-exact', file: '123-exact.txt', name: 'exact.txt', path: '/tmp/123-exact.txt' }],
  }]; });
  const href = `/wheelchair/api/threads/${id}/files/123-exact.txt`;
  await thread(page, id);
  await page.reload();
  const full = page.locator('#chat .bubble.human:not(.pending)', { hasText: 'exact delivered body' });
  await expect.poll(() => full.textContent()).toBe(body);
  await expect(page.locator('#chat a.sent-file', { hasText: 'exact.txt' })).toHaveAttribute('href', href);
  await thread(page, usage.id);
  await page.reload();
  await page.locator('.wc-asst-float').click();
  const panel = page.locator('.wc-asst-panel');
  const popup = panel.locator('.wc-asst-human', { hasText: 'exact delivered body' });
  await expect.poll(() => popup.textContent()).toBe(body);
  await expect(panel.locator('.wc-asst-file', { hasText: 'exact.txt' })).toHaveAttribute('href', href);
});

test('receiving thread renders T5 structured handoff queued/sent attribution with exact literal body and URLs, and own project-lead literal [attached:] stays literal', async ({ page }) => {
  const made = await make('/tmp/work/wheelchair', 'Receiving handoff thread');
  const sentBody = '[wc:project-lead] delivered handoff\n\n[attached: /tmp/fake-sent.txt]';
  const queuedBody = '[wc:project-lead] queued handoff\n\n[attached: /tmp/fake-queued.txt]';
  const t1 = '2026-01-01T00:00:01.000Z';
  const t2 = '2026-01-01T00:00:02.000Z';
  await ctx.timedTranscript(made.id, [
    ['assistant', 'Received handoff', t2],
  ]);
  await ctx.patch(made.id, (t) => {
    const leadName = t.sessions[0].name;
    t.sent = [{
      to: leadName,
      source: 'user',
      at: t1,
      queue_id: 'q-sent-handoff',
      submit_id: 's-sent-handoff',
      text: `[wc:project-lead] ${sentBody}\n\n[attached: /tmp/machine/123-sent.txt]`,
      raw_text: sentBody,
      attribution: 'project-lead',
      handoff_operation_id: 'op-sent-1',
      attachments: [{ ref: 'r-sent', file: '123-sent.txt', name: 'sent.txt', path: '/tmp/machine/123-sent.txt' }],
    }];
    const queue = [
      {
        id: 'q-pl-handoff',
        source: 'user',
        at: '2030-01-01T00:00:05.000Z',
        text: `[wc:project-lead] ${queuedBody}\n\n[attached: /tmp/machine/456-queued.txt]`,
        raw_text: queuedBody,
        attribution: 'project-lead',
        handoff_operation_id: 'op-queued-1',
        attachments: [{ ref: 'r-queued', file: '456-queued.txt', name: 'queued.txt', path: '/tmp/machine/456-queued.txt' }],
      },
      { id: 'q-user', source: 'user', at: '2030-01-01T00:00:06.000Z', text: 'ordinary queued msg' },
    ];
    t.sessions[0].queue = queue;
    t.queues = { [leadName]: queue };
  });

  const chatRes = await api(ctx, `/threads/${made.id}/chat`);
  expect(chatRes.status).toBe(200);
  const projectedQueued = chatRes.body.thread.sessions.flatMap((s) => s.queue || []).find((q) => q.id === 'q-pl-handoff');
  expect(projectedQueued).toMatchObject({
    id: 'q-pl-handoff',
    text: queuedBody,
    by: 'project-lead',
    attachments: [{ file: '456-queued.txt', name: 'queued.txt' }],
  });

  await thread(page, made.id);
  const queuedBubble = page.locator('#chat .bubble.human.pending', { hasText: 'queued handoff' });
  await expect(queuedBubble.locator('.by-assistant')).toHaveText('From your project lead');
  await expect(queuedBubble).toContainText(queuedBody);
  await expect(queuedBubble.locator('.take-back')).toHaveCount(0);
  const queuedRow = queuedBubble.locator('xpath=following-sibling::div[contains(@class,"sent-attachments")][1]');
  await expect(queuedRow.locator('a.sent-file', { hasText: 'queued.txt' })).toHaveAttribute(
    'href',
    `/wheelchair/api/threads/${made.id}/files/456-queued.txt`,
  );

  const ordinaryQueued = page.locator('#chat .bubble.human.pending', { hasText: 'ordinary queued msg' });
  await expect(ordinaryQueued.locator('.take-back')).toHaveCount(1);

  const sentBubble = page.locator('#chat .bubble.human:not(.pending)', { hasText: 'delivered handoff' });
  await expect(sentBubble.locator('.by-assistant')).toHaveText('From your project lead');
  await expect(sentBubble).toContainText(sentBody);
  const sentRow = sentBubble.locator('xpath=following-sibling::div[contains(@class,"sent-attachments")][1]');
  await expect(sentRow.locator('a.sent-file', { hasText: 'sent.txt' })).toHaveAttribute(
    'href',
    `/wheelchair/api/threads/${made.id}/files/123-sent.txt`,
  );
  await expect(page.locator('#chat')).not.toContainText('/tmp/machine/');

  // Own project-lead draft literal [attached:] text stays persisted queued literal without creating attachment links.
  await settings({ project_leads: 'on' });
  const plId = await leadFor('/tmp/work/wheelchair');
  ctx.machine.startOk = false;
  await thread(page, plId);
  await expect(page.locator('#msg')).toBeEnabled();
  const literalDraft = 'Own literal draft\n\n[attached: /tmp/not-uploaded.txt]';
  const msgPosted = posted(page, plId);
  await page.locator('#msg').fill(literalDraft);
  await page.locator('#send').click();
  await msgPosted;
  await expect(page.locator('#msg')).toHaveValue('');
  const plPending = page.locator('#chat .bubble.human.pending', { hasText: 'Own literal draft' });
  await expect(plPending).toContainText('[attached: /tmp/not-uploaded.txt]');
  await expect(page.locator('#chat a.sent-file')).toHaveCount(0);
  await page.reload();
  const plPendingReloaded = page.locator('#chat .bubble.human.pending', { hasText: 'Own literal draft' });
  await expect(plPendingReloaded).toContainText('[attached: /tmp/not-uploaded.txt]');
  await expect(page.locator('#chat a.sent-file')).toHaveCount(0);
});

test('project-lead conversation keeps legacy attributed card queue entries', async ({ page }) => {
  const usage = await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/wheelchair');
  await seed(id, usage.id, []);
  await ctx.patch(id, (t) => {
    const item = { id: 'legacy-card', source: 'card', at: '2026-01-05T00:00:00.000Z', text: '[wc:assistant] [card q1] picked: A' };
    t.sessions[0].queue = [item]; t.queues = { [t.sessions[0].name]: [item] };
  });
  await thread(page, id);
  const bubble = page.locator('#chat .bubble.human.pending', { hasText: 'Picked A' });
  await expect(bubble.locator('.by-assistant')).toHaveText('From your assistant');
  await expect(bubble.locator('.take-back')).toHaveCount(0);
});

for (const mode of ['full', 'popup']) {
  test(`${mode} retains a committed take-back through project disconnect`, async ({ page }) => {
    const usage = await make('/tmp/work/wheelchair', 'Usage page');
    await settings({ project_leads: 'on' });
    const id = await leadFor('/tmp/work/wheelchair');
    await seed(id, usage.id, []);
    const literal = mode === 'full' ? '[wc:project-lead] safe recovered text' : '[wc:assistant] safe recovered text';
    const item = { id: `q-disconnect-${mode}`, text: literal, source: 'user', at: '2026-01-05T00:00:00.000Z', attachments: [
      { ref: 'ref-b', file: '2-b.txt', name: 'b.txt' }, { ref: 'ref-a', file: '1-a.txt', name: 'a.txt' },
    ] };
    await ctx.patch(id, (t) => { t.sessions[0].queue = [item]; t.queues = { [t.sessions[0].name]: [item] }; });
    let first = true, dropped = false, disconnected = true, refused = 0;
    const calls = [];
    await page.route(`**/api/threads/${id}/take-back`, async (route) => {
      const body = route.request().postDataJSON(); calls.push(body);
      if (first && !body.ack) {
        first = false;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        await route.abort();
        dropped = true;
      } else if (!body.ack && disconnected) {
        await route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'temporarily disconnected' }) });
        refused++;
      } else {
        await route.continue();
      }
    });
    await thread(page, mode === 'full' ? id : usage.id);
    if (mode === 'popup') await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const button = mode === 'full' ? page.locator('#chat .pending .take-back') : panel.locator('.wc-asst-take-back');
    const bubble = mode === 'full' ? page.locator('#chat .bubble.human.pending') : panel.locator('.wc-asst-human.wc-asst-pending');
    await expect(bubble).toContainText(literal);
    await expect(bubble.locator(mode === 'full' ? '.by-assistant' : '.wc-asst-tag')).toHaveCount(0);
    await expect(mode === 'full' ? page.locator('#chat .sent-attachments .sent-file') : panel.locator('.wc-asst-file')).toHaveCount(2);
    await expect(button).toBeVisible(); await button.click();
    await expect.poll(() => dropped).toBe(true);
    if (mode === 'popup') { await panel.locator('.wc-asst-close').click(); await page.locator('.wc-asst-float').click(); }
    else await page.reload();
    await expect.poll(() => refused, { timeout: 15000 }).toBeGreaterThan(0);
    const read = () => page.evaluate(async (tid) => { const store = WCProjectLeadDraft.open(tid); const snap = await store.read(); await store.close(); return snap; }, id);
    expect((await read()).pending).toContain(item.id);
    disconnected = false;
    if (mode === 'popup') await panel.locator('.wc-asst-close').click();
    else await page.reload();
    if (mode === 'popup') await page.locator('.wc-asst-float').click();
    else await page.reload();
    const input = mode === 'full' ? page.locator('#msg') : panel.locator('.wc-asst-input');
    const chips = mode === 'full' ? page.locator('.attachment-chip') : panel.locator('.wc-asst-attachments .attachment-chip');
    await expect(input).toHaveValue(literal);
    await expect(chips).toHaveCount(2);
    await expect(chips.nth(0)).toContainText('b.txt');
    await expect(chips.nth(1)).toContainText('a.txt');
    await expect.poll(async () => (await read()).restored[item.id]?.ack).toBe(true);
    const snap = await read(); expect(snap.pending).toEqual([]); expect(snap.entries.map(e => e.ref.ref)).toEqual(['ref-b', 'ref-a']);
    expect(calls.filter(c => !c.ack).every(c => c.id === item.id)).toBe(true);
  });
}

for (const mode of ['full', 'popup']) {
  test(`${mode} delivery race settles pending without changing draft`, async ({ page }) => {
    const usage = await make('/tmp/work/wheelchair', 'Usage page');
    await settings({ project_leads: 'on' });
    const id = await leadFor('/tmp/work/wheelchair'); const leadName = await seed(id, usage.id, []);
    ctx.machine.sessions.set(leadName, ctx.machine.sessions.get(ctx.lead(usage.id).name));
    ctx.enrollForSendNow({ name: leadName });
    const item = { id: `q-race-${mode}`, text: 'delivered text', source: 'user', at: '2026-01-05T00:00:00.000Z', attachments: [{ ref: 'delivered-ref', file: 'delivered.txt', name: 'delivered.txt' }] };
    await ctx.patch(id, t => { Object.assign(t.sessions[0], { queue: [item], ready: true, turn_ended: false }); t.queues = { [t.sessions[0].name]: [item] }; });
    let disposition;
    await page.route(`**/api/threads/${id}/take-back`, async route => {
      const delivered = await api(ctx, `/threads/${id}/send-now`, { method: 'POST', body: { at: item.at } });
      expect(delivered.status, JSON.stringify(delivered.body)).toBe(202); expect(delivered.body.sent).toBe(true);
      const response = await route.fetch(); disposition = (await response.json()).disposition; await route.fulfill({ response });
    });
    await thread(page, mode === 'full' ? id : usage.id);
    if (mode === 'popup') await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const input = mode === 'full' ? page.locator('#msg') : panel.locator('.wc-asst-input');
    const attach = mode === 'full' ? page.locator('#attach') : panel.locator('.wc-asst-attach');
    const chips = mode === 'full' ? page.locator('.attachment-chip') : panel.locator('.wc-asst-attachments .attachment-chip');
    await input.fill('existing draft');
    await attachFiles(page, attach, { name: 'existing.txt', mimeType: 'text/plain', buffer: Buffer.from('existing') });
    await expect(chips).toHaveCount(1);
    const button = mode === 'full' ? page.locator('#chat .pending .take-back') : panel.locator('.wc-asst-take-back');
    await expect(button).toBeVisible(); await button.click();
    await expect.poll(() => disposition).toBe('delivered');
    const read = () => page.evaluate(async tid => { const store = WCProjectLeadDraft.open(tid); const snap = await store.read(); await store.close(); return snap; }, id);
    await expect.poll(async () => (await read()).pending).toEqual([]);
    await expect(input).toHaveValue('existing draft'); await expect(chips).toHaveCount(1); await expect(chips).toContainText('existing.txt');
    expect((await read()).entries).toHaveLength(1);
  });
}

test('full project-lead thread Following list: error/retry, loaded empty, current title/link, refresh, focus/overlay, and reload', async ({ page }) => {
  const t1 = await make('/tmp/work/wheelchair', 'Prepare the 1.4 release');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');
  let mode = 'error';
  await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
    if (mode === 'error') {
      await route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'follows load failed' }) });
    } else if (mode === 'empty') {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [] }) });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [{ id: t1.id, title: 'Prepare the 1.4 release' }] }) });
    }
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await thread(page, leadId);
  const toggle = page.locator('.follow-toggle');
  await expect(toggle).toBeVisible();
  await toggle.click();
  await expect(page.locator('.follow-list-error')).toContainText('Could not load followed threads');

  mode = 'empty';
  await page.locator('.follow-list').getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.follow-list-empty')).toContainText('No followed threads yet');
  await expect(toggle).toContainText('0');

  mode = 'populated';
  await page.locator('.follow-list').getByRole('button', { name: 'Refresh followed threads' }).click();
  await expect(toggle).toContainText('1');
  const row = page.locator('.follow-row');
  await expect(row).toHaveCount(1);
  await expect(row).toContainText('Prepare the 1.4 release');
  await expect(row).toHaveAttribute('href', `/wheelchair/app/thread?id=${t1.id}`);

  // Escape closes the overlay and returns focus to the toggle button.
  await page.keyboard.press('Escape');
  await expect(page.locator('.follow-list')).toBeHidden();
  await expect(toggle).toBeFocused();

  // Reloading fetches the list again without starting a session.
  await page.reload();
  await expect(toggle).toContainText('1');
  const leadData = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${leadId}.json`), 'utf8'));
  expect(leadData.sessions).toHaveLength(0);
});

test('C2: full project-lead thread Resume chat works with zero queued items and clears non-chat status after success', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Usage page');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');
  let resumed = false;
  let resumeBody = null;

  await page.route(`**/api/threads/${leadId}/project-lead-follows`, async (route) => {
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ follows: [] }) });
  });
  await page.route(`**/api/threads/${leadId}/chat*`, async (route) => {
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

  await thread(page, leadId);
  const note = page.locator('#queued-note');
  await expect(note).toBeVisible();
  await expect(note).toContainText('Follow update delivery could not be confirmed.');
  await expect(page.locator('#chat .pending')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Restart lead', exact: true })).toHaveCount(0);
  await expect(page.locator('#msg')).toBeEnabled();

  await note.getByRole('button', { name: 'Resume chat' }).click();
  await expect.poll(() => resumed).toBe(true);
  expect(resumeBody).toBe('{}');
  await expect(note).toBeHidden();
});

test('full project-lead thread Following list keeps focus inside overlay across open, async load, and refresh on desktop', async ({ page }) => {
  const t1 = await make('/tmp/work/wheelchair', 'Prepare the 1.4 release');
  const t2 = await make('/tmp/work/wheelchair', 'Fix sign-in on mobile');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');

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

  await page.setViewportSize({ width: 1280, height: 800 });
  await thread(page, leadId);
  const toggle = page.locator('.follow-toggle');
  await expect(toggle).toBeVisible();
  await expect.poll(() => Boolean(pendingFulfill)).toBe(true);

  // Open while initial load is in flight (Refresh is disabled): focus lands on Close inside overlay.
  await toggle.click();
  const list = page.locator('.follow-list');
  const refreshBtn = list.getByRole('button', { name: 'Refresh followed threads' });
  const closeBtn = list.getByRole('button', { name: 'Close followed threads' });
  await expect(list).toBeVisible();
  await expect(refreshBtn).toBeDisabled();
  await expect(closeBtn).toBeFocused();

  // Completing async load rebuilds list without dropping focus.
  pendingFulfill();
  pendingFulfill = null;
  await expect(list.locator('.follow-row')).toHaveCount(1);
  await expect(refreshBtn).toBeEnabled();
  await expect(closeBtn).toBeFocused();

  // Refresh while focused on Refresh moves focus to Close while Refresh is disabled, and preserves focus after async reload.
  await refreshBtn.click();
  await expect.poll(() => Boolean(pendingFulfill)).toBe(true);
  await expect(refreshBtn).toBeDisabled();
  await expect(closeBtn).toBeFocused();
  pendingFulfill();
  pendingFulfill = null;
  await expect(list.locator('.follow-row')).toHaveCount(2);
  await expect(closeBtn).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();
  await expect(toggle).toBeFocused();
});

// Memory route doubles isolate the browser contract until the hub implementation lands.
for (const [name, size] of SIZES) {
  test(`project memory review, correction and repoll (${name})`, async ({ page }) => {
    const ordinary = await make('/tmp/work/fieldnotes', 'Planning');
    await settings({ project_leads: 'on' });
    const id = await leadFor('/tmp/work/fieldnotes');
    // Route double: the four approved sample entries, with stable source references.
    await seed(id, ordinary.id, [['assistant', 'Fieldnotes should stay quick to use offline, especially when someone is in the field with a poor connection. I’ll keep the team’s preference for small, reviewable changes in mind as we plan.', '2026-12-13T00:00:00.000Z']], true);
    await ctx.timedTranscript(id, [
      ['human', 'What should we keep in mind as we plan the next release?', '2026-12-13T00:00:00.000Z'],
      ['assistant', 'Fieldnotes should stay quick to use offline, especially when someone is in the field with a poor connection. I’ll keep the team’s preference for small, reviewable changes in mind as we plan.', '2026-12-13T00:00:01.000Z'],
    ]);
    let revision = 'r1', text = 'Keep changes small and reviewable; explain trade-offs before choosing.', gets = 0, patches = [], failSave = true;
    const source = { label: 'Project Lead conversation · Nov 27', href: '/wheelchair/app/thread?id=' + id, excerpt: '“Let’s keep changes small enough to review easily, and talk through the trade-offs before we choose.”' };
    const samples = [
      { id: 'goal', category: 'Goal', text: 'Fieldnotes should be fast and usable offline, even on a poor connection.', revision: 'g1', source: { label: 'Project Lead conversation · Dec 8', href: '/wheelchair/app/thread?id=' + id } },
      { id: 'decision', category: 'Decision', text: 'Store notes locally first; sync when a connection is available.', revision: 'd1', source: { label: 'Offline sync thread · Dec 5', href: '/wheelchair/app/thread?id=' + id } },
      { id: 'preference', category: 'Preference', text: 'Use plain language in the interface and avoid technical jargon.', revision: 'p1', source: { label: 'Project Lead conversation · Nov 30', href: '/wheelchair/app/thread?id=' + id } },
    ];
    await page.route(`**/api/threads/${id}/memory**`, async route => {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON(); patches.push(body);
        if (failSave) { failSave = false; return route.fulfill({ status: 500, json: { ok: false } }); }
        if (body.revision !== revision) return route.fulfill({ status: 409, json: { ok: false } });
        text = body.text; revision = 'r3';
        return route.fulfill({ json: { ok: true, entry: { id: 'one', category: 'Working convention', text, revision, source, correction: {} } } });
      }
      gets++;
      const query = new URL(route.request().url()).searchParams.get('query') || '';
      return route.fulfill({ json: { ok: true, entries: [...samples, { id: 'one', category: 'Working convention', text, revision, source }].filter(entry => !query || entry.text.toLowerCase().includes(query.toLowerCase())), next_cursor: null } });
    });
    await page.setViewportSize(size);
    await thread(page, ordinary.id);
    if (name === 'desktop') { await page.locator('.wc-asst-float').click(); await page.locator('.wc-asst-panel').getByRole('link', { name: /Open thread/ }).click(); }
    else await thread(page, id);
    await page.getByRole('button', { name: 'Memory', exact: true }).click();
    await expect(page.getByText('Keep changes small and reviewable; explain trade-offs before choosing.')).toBeVisible();
    await captureMemory(page, `${name}-review`);
    const search = page.getByRole('searchbox', { name: 'Search memory' });
    await search.fill('missing'); await expect(page.getByText('No matching memories.')).toBeVisible();
    await search.fill(''); await expect(page.getByText('Keep changes small and reviewable; explain trade-offs before choosing.')).toBeVisible();
    await page.getByRole('button', { name: 'Edit Working convention' }).click();
    await page.locator('#memory-draft').fill('Keep changes small and reviewable. Discuss trade-offs with Collin before choosing an approach.');
    await captureMemory(page, `${name}-edit`);
    await page.getByRole('button', { name: 'Save correction' }).click();
    await expect(page.getByText('Could not save your correction. Try again.')).toBeVisible();
    await expect(page.locator('#memory-draft')).toHaveValue('Keep changes small and reviewable. Discuss trade-offs with Collin before choosing an approach.');
    revision = 'r2'; const before = gets; await expect.poll(() => gets, { timeout: 8000 }).toBeGreaterThan(before);
    await expect(page.locator('#memory-draft')).toHaveValue('Keep changes small and reviewable. Discuss trade-offs with Collin before choosing an approach.');
    await page.getByRole('button', { name: 'Save correction' }).click();
    await expect(page.getByText(/changed since you started/)).toBeVisible();
    expect(patches[1].revision).toBe('r1');
    await page.getByRole('button', { name: 'Save correction' }).click();
    await expect(page.getByText(/Correction saved/)).toBeVisible();
    if (name === 'phone') await captureMemory(page, 'phone-saved');
    const after = gets; await expect.poll(() => gets, { timeout: 8000 }).toBeGreaterThan(after);
    await expect(page.getByText(/Correction saved/)).toBeVisible();
    await page.keyboard.press('Escape'); await expect(page.getByRole('dialog', { name: 'Project memory' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Memory', exact: true })).toBeFocused();
  });
}

test('Threads creates the current lead after re-addition and keeps the retired history readable', async ({ page }) => {
  const project = '/tmp/work/fieldnotes';
  const folder = { name: 'Fieldnotes', machine: 'hub', path: project };
  const ordinary = await make(project, 'Planning');
  await settings({ project_leads: 'on' });
  const old = await leadFor(project);
  await seed(old, ordinary.id, [['assistant', 'Retired history remains readable.', '2026-01-01T00:00:00.000Z']], false);
  const removed = await api(ctx, '/projects/remove', { method: 'POST', body: { machine: 'hub', path: project } });
  expect(removed.status, JSON.stringify(removed.body)).toBe(200);
  const added = await api(ctx, '/settings/saved-dirs', { method: 'POST', body: folder });
  expect(added.status, JSON.stringify(added.body)).toBe(201);
  await ctx.patch(old, (record) => {
    record.updated_at = '2099-01-01T00:00:00.000Z';
    record.sessions[0].ended_at = record.updated_at;
  });
  const projectStatus = () => api(ctx, '/project-lead?' + new URLSearchParams({ machine: 'hub', project }));
  expect((await projectStatus()).body.thread).toBeNull();
  await open(page, 'threads');
  await page.locator('.lead-row a.title').click();
  await page.waitForURL(/\/thread\?id=/);
  const current = new URL(page.url()).searchParams.get('id');
  expect(current).not.toBe(old);
  expect((await projectStatus()).body).toMatchObject({ thread: current, lead_live: false });
  await thread(page, old);
  await expect(page.getByLabel('Chat').getByText('Retired history remains readable.')).toBeVisible();
  await expect(page.getByText(/Project removed/)).toBeVisible();
  await expect(page.locator('#send')).toBeDisabled();
  await page.getByRole('button', { name: 'Open current conversation' }).click();
  await page.waitForURL(new RegExp('id=' + current));
});

test('memory route double preserves loaded pages and fences a save from a reopened panel', async ({ page }) => {
  const ordinary = await make('/tmp/work/fieldnotes', 'Planning');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/fieldnotes');
  let gets = 0, patches = 0, release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route(`**/api/threads/${id}/memory**`, async route => {
    if (route.request().method() === 'PATCH') {
      patches++; await pending;
      return route.fulfill({ json: { ok: true, entry: { id: 'a', category: 'Goal', text: 'Old save', revision: '2', source: {} } } }).catch(() => {});
    }
    gets++;
    const second = new URL(route.request().url()).searchParams.has('cursor');
    return route.fulfill({ json: { ok: true, entries: [{ id: second ? 'b' : 'a', category: second ? 'Decision' : 'Goal', text: second ? 'Second page' : 'First page', revision: '1', source: {} }], next_cursor: second ? null : 'next' } });
  });
  await thread(page, id);
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await page.getByRole('button', { name: 'Load more' }).click();
  await expect(page.getByText('Second page')).toBeVisible();
  const before = gets; await expect.poll(() => gets, { timeout: 8000 }).toBeGreaterThan(before + 1);
  await expect(page.getByText('Second page')).toBeVisible();
  await page.getByRole('button', { name: 'Edit Goal' }).click();
  await page.locator('#memory-draft').fill('Old save');
  await page.getByRole('button', { name: 'Save correction' }).click();
  await expect(page.getByRole('button', { name: 'Saving…' })).toBeDisabled();
  expect(patches).toBe(1);
  await page.getByRole('button', { name: 'Close project memory' }).click();
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await expect(page.locator('#memory-draft')).toHaveValue('Old save');
  release();
  await expect(page.getByText('Correction saved')).toHaveCount(0);
  await expect(page.locator('#memory-draft')).toHaveValue('Old save');
});


test('reviewing memory while stopped does not wake the lead (route double)', async ({ page }) => {
  const ordinary = await make('/tmp/work/fieldnotes', 'Planning');
  await settings({ project_leads: 'on' });
  const id = await leadFor('/tmp/work/fieldnotes');
  await seed(id, ordinary.id, [], false);
  await page.route(`**/api/threads/${id}/memory**`, route => route.fulfill({ json: { ok: true, entries: [], next_cursor: null } }));
  await thread(page, id);
  const before = (await api(ctx, '/threads/' + id + '/chat')).body.thread.sessions.filter(session => session.live).length;
  expect(before).toBe(0);
  await page.getByRole('button', { name: 'Memory', exact: true }).click();
  await expect(page.getByText('No project memory yet.')).toBeVisible();
  expect((await api(ctx, '/threads/' + id + '/chat')).body.thread.sessions.filter(session => session.live).length).toBe(0);
});

test('full-page Followed threads dropdown shows active delegation badge, finish label, and Stop button removes it', async ({ page }) => {
  const t1 = await make('/tmp/work/wheelchair', 'Fix mobile header wrapping');
  const t2 = await make('/tmp/work/wheelchair', 'Refactor webhook retry backoff');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');

  let activeDelegation = {
    delegation_id: 'del-full-1',
    status: 'active',
    target_finish: 'pr_built',
    target_finish_label: 'Built PR',
    boundary_note: 'Ask before pushing',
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

  await page.setViewportSize({ width: 1280, height: 800 });
  await thread(page, leadId);
  const toggle = page.locator('.follow-toggle');
  await toggle.click();

  const list = page.locator('.follow-list');
  await expect(list).toBeVisible();
  const delegatedItem = list.locator('.follow-item.delegated');
  await expect(delegatedItem).toHaveCount(1);
  await expect(delegatedItem.locator('.badge.driving')).toContainText('Driving');
  await expect(delegatedItem.locator('.follow-item-finish')).toContainText('Built PR');
  await expect(delegatedItem.locator('.follow-item-finish')).toContainText('Ask before pushing');
  await expect(list.locator('.follow-item.compact .follow-only-pill')).toContainText('Following');

  await delegatedItem.locator('.follow-stop-btn').click();
  await expect.poll(() => stopPayload?.thread).toBe(t1.id);
  await expect(list.locator('.follow-item.delegated')).toHaveCount(0);
  await expect(list.locator('.follow-item.compact')).toHaveCount(2);
});

test('target thread active handoff banner shows finish label, .delegation-lead link, and Stop clears it', async ({ page }) => {
  const target = await make('/tmp/work/wheelchair', 'Fix mobile header wrapping');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');

  let delegated = true;
  let stopped = false;
  await page.route(`**/api/threads/${target.id}/chat**`, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    data.thread.project_lead_delegation = delegated ? {
      project_lead_thread_id: leadId,
      delegation_id: 'del-banner-1',
      status: 'active',
      target_finish: 'pr_built',
      target_finish_label: 'Built PR',
      boundary_note: 'Ask before pushing',
      activated_at: '2026-12-14T01:00:00.000Z',
      origin: 'chat',
    } : null;
    await fulfillChatJson(route, response, data);
  });
  await page.route(`**/api/threads/${target.id}/project-lead-delegation/stop`, async (route) => {
    stopped = true;
    delegated = false;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ok: true, already_stopped: false, delegation: { status: 'stopped', end_reason: 'user_stop' } }),
    });
  });

  await page.setViewportSize({ width: 1280, height: 800 });
  await thread(page, target.id);

  const bar = page.locator('.delegation-bar');
  await expect(bar).toBeVisible();
  const leadLink = bar.locator('a.delegation-lead');
  await expect(leadLink).toHaveAttribute('href', `/wheelchair/app/thread?id=${encodeURIComponent(leadId)}`);
  await expect(bar).toContainText('Target: Built PR');
  await expect(bar).toContainText('Ask before pushing');

  await bar.locator('.delegation-stop').click();
  await expect.poll(() => stopped).toBe(true);
  await expect(bar).toBeHidden();
});

test('full-page project-lead chat renders delegation_finished notice with summary', async ({ page }) => {
  const target = await make('/tmp/work/wheelchair', 'Fix mobile header wrapping');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');
  const leadName = await startLiveLead(leadId);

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

  await page.setViewportSize({ width: 1280, height: 800 });
  await thread(page, leadId);

  const notice = page.locator('.delegation-notice');
  await expect(notice).toBeVisible();
  await expect(notice).toContainText('Finished:');
  await expect(notice).toContainText('Fix mobile header wrapping');
  await expect(notice).toContainText('Built PR');
  await expect(notice).toContainText('Opened PR #42 and verified all checks pass.');
  await expect(notice.locator('a')).toHaveAttribute('href', `/wheelchair/app/thread?id=${encodeURIComponent(target.id)}`);
});

test('full-page WCNotices.isFinished rejects Kimi transcript warning notices', async ({ page }) => {
  await make('/tmp/work/wheelchair', 'Notice Check Target');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');
  await page.setViewportSize({ width: 1280, height: 800 });
  await thread(page, leadId);
  const checks = await page.evaluate(() => ({
    warningIsFinished: window.WCNotices.isFinished({ type: 'notice', text: "Couldn't read this Kimi Code transcript", at: '2026-12-14T00:00:00.000Z' }),
    delegationIsFinished: window.WCNotices.isFinished({ type: 'notice', kind: 'delegation_finished', id: 'n1', thread: 't1', at: '2026-12-14T00:00:00.000Z' }),
  }));
  expect(checks.warningIsFinished).toBe(false);
  expect(checks.delegationIsFinished).toBe(true);
});

test('full-page banner and Driving row from real delegation and /chat?compact=1 clear on real Stop', async ({ page }) => {
  const target = await make('/tmp/work/wheelchair', 'Fix mobile header wrapping');
  await settings({ project_leads: 'on' });
  const leadId = await leadFor('/tmp/work/wheelchair');
  const leadName = await startLiveLead(leadId);

  const delRes = await machinePost(ctx, '/machine/project-lead', {
    calling_session: leadName,
    action: 'delegate',
    thread: target.id,
    target_finish: 'pr_built',
    boundary_note: 'Ask before pushing',
  });
  expect(delRes.status, JSON.stringify(delRes.body)).toBe(200);

  await page.setViewportSize({ width: 1280, height: 800 });
  await thread(page, target.id);
  const banner = page.locator('.delegation-bar');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('Target: Built PR');
  await expect(banner).toContainText('Ask before pushing');

  await thread(page, leadId);
  await page.locator('.follow-toggle').click();
  const list = page.locator('.follow-list');
  const delegatedItem = list.locator('.follow-item.delegated');
  await expect(delegatedItem).toHaveCount(1);
  await expect(delegatedItem.locator('.badge.driving')).toContainText('Driving');
  await expect(delegatedItem.locator('.follow-item-finish')).toContainText('Built PR');
  await expect(delegatedItem.locator('.follow-item-finish')).toContainText('Ask before pushing');

  await delegatedItem.locator('.follow-stop-btn').click();
  await expect(list.locator('.follow-item.delegated')).toHaveCount(0);
  await expect(list.locator('.follow-item')).toHaveCount(1);

  await thread(page, target.id);
  await expect(page.locator('.delegation-bar')).toBeHidden();
});

test.describe('remediation 1 handoff UI regressions', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('full-page Followed threads Stop discards stale in-flight GET and sends a fresh GET', async ({ page }) => {
    const t1 = await make('/tmp/work/wheelchair', 'Fix mobile header wrapping');
    const t2 = await make('/tmp/work/wheelchair', 'Refactor webhook retry backoff');
    await settings({ project_leads: 'on' });
    const leadId = await leadFor('/tmp/work/wheelchair');

    const activeDelegation = {
      delegation_id: 'del-full-race-1',
      status: 'active',
      target_finish: 'pr_built',
      target_finish_label: 'Built PR',
      boundary_note: 'Ask before pushing',
      activated_at: '2026-12-14T01:00:00.000Z',
      origin: 'chat',
    };
    let delegated = true;
    let getCount = 0;
    let releaseHeldGet = null;
    const heldGetStarted = new Promise((resolve) => {
      page._resolveHeldGetStarted = resolve;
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
        page._resolveHeldGetStarted();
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

    await page.setViewportSize({ width: 1280, height: 800 });
    await thread(page, leadId);
    await page.locator('.follow-toggle').click();
    const list = page.locator('.follow-list');
    await expect(list.locator('.follow-item.delegated')).toHaveCount(1);
    await expect(list.locator('.follow-refresh')).toBeEnabled();

    // Trigger an ordinary refresh and hold it open while Stop runs.
    await list.locator('.follow-refresh').click();
    await heldGetStarted;

    await list.locator('.follow-stop-btn').click();
    await expect.poll(() => getCount).toBe(4);
    await expect(list.locator('.follow-item.delegated')).toHaveCount(0);
    await expect(list.locator('.follow-item.compact')).toHaveCount(2);

    // Release the stale in-flight GET (which still has delegation active).
    releaseHeldGet();
    await page.waitForTimeout(100);
    await expect(list.locator('.follow-item.delegated')).toHaveCount(0);
    await expect(list.locator('.follow-item.compact')).toHaveCount(2);
  });

  test('target thread banner shows "Project lead is driving this thread" on phone (390px) and hides "this thread" on desktop (1280px)', async ({ page }) => {
    const target = await make('/tmp/work/wheelchair', 'Fix mobile header wrapping');
    await settings({ project_leads: 'on' });
    const leadId = await leadFor('/tmp/work/wheelchair');

    await page.route(`**/api/threads/${target.id}/chat**`, async (route) => {
      const { response, json: data } = await fetchUnconditionalChat(route);
      data.thread.project_lead_delegation = {
        project_lead_thread_id: leadId,
        delegation_id: 'del-banner-phone-1',
        status: 'active',
        target_finish: 'pr_ready',
        target_finish_label: 'PR ready',
        boundary_note: 'Ask before pushing',
        activated_at: '2026-12-14T01:00:00.000Z',
        origin: 'chat',
      };
      await fulfillChatJson(route, response, data);
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await thread(page, target.id);
    const bar = page.locator('.delegation-bar');
    const leadLink = bar.locator('a.delegation-lead');
    await expect(bar).toBeVisible();
    await expect(leadLink).toHaveText('Project lead is driving this thread');
    await expect(leadLink.locator('.delegation-lead-phone')).toBeVisible();
    await expect(bar.locator('.delegation-stop')).toBeVisible();

    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(leadLink.locator('.delegation-lead-phone')).toBeHidden();
    const visibleText = await leadLink.evaluate((el) => el.innerText.trim());
    expect(visibleText).toBe('Project lead is driving');
  });

  test('thread list sidebar shows "Driven by project lead · ..." and "Driving 1 thread · Following N", and clears both after Stop', async ({ page }) => {
    const t1 = await make('/tmp/work/wheelchair', 'Fix mobile header wrapping');
    const t2 = await make('/tmp/work/wheelchair', 'Refactor webhook retry backoff');
    await settings({ project_leads: 'on' });
    const leadId = await leadFor('/tmp/work/wheelchair');

    let active = true;
    await page.route('**/api/threads?view=list', async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      for (const row of json.threads || []) {
        if (row.id === t1.id && active) row.driven_by_project_lead = true;
        if (row.id === t2.id) row.followed_by_project_lead = true;
        if (row.id === leadId && active) row.project_lead_handoffs = { driving: 1, following: 2 };
      }
      await route.fulfill({ response, json });
    });
    await page.route(`**/api/threads/${t1.id}/chat**`, async (route) => {
      const { response, json: data } = await fetchUnconditionalChat(route);
      data.thread.project_lead_delegation = active ? {
        project_lead_thread_id: leadId,
        delegation_id: 'del-sidebar-1',
        status: 'active',
        target_finish: 'pr_ready',
        target_finish_label: 'PR ready',
        boundary_note: 'Ask before pushing',
        activated_at: '2026-12-14T01:00:00.000Z',
        origin: 'chat',
      } : null;
      await fulfillChatJson(route, response, data);
    });
    await page.route(`**/api/threads/${t1.id}/project-lead-delegation/stop`, async (route) => {
      active = false;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, already_stopped: false, delegation: { status: 'stopped', end_reason: 'user_stop' } }),
      });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await thread(page, t1.id);

    const sidebar = page.locator('#list');
    const targetRow = sidebar.locator(`li.row[data-id="${t1.id}"]`);
    const leadRow = sidebar.locator(`li.row[data-id="${leadId}"]`);
    await expect(targetRow.locator('.sub')).toContainText(/^Driven by project lead · /);
    await expect(leadRow.locator('.sub')).toHaveText('Driving 1 thread · Following 2');
    await expect(sidebar.locator(`li.row[data-id="${t2.id}"] .sub`)).toContainText(/^Following · /);

    // Stop from banner, then reload to get a fresh list poll without waiting on the 3s timer.
    await page.locator('.delegation-stop').click();
    await expect(page.locator('.delegation-bar')).toBeHidden();
    await page.reload();
    await expect(targetRow.locator('.sub')).not.toContainText('Driven by project lead');
    await expect(leadRow.locator('.sub')).not.toContainText('Driving 1 thread');
  });

  test('target thread banner stays hidden when an earlier /chat response arrives after Stop while fresh /chat is held', async ({ page }) => {
    const target = await make('/tmp/work/wheelchair', 'Stale chat after Stop');
    await settings({ project_leads: 'on' });
    const leadId = await leadFor('/tmp/work/wheelchair');

    let chatSeq = 0;
    let active = true;
    let releaseStaleChat;
    let resolveStaleStarted;
    const staleStarted = new Promise((resolve) => { resolveStaleStarted = resolve; });
    let releaseFreshChat;
    let resolveFreshStarted;
    const freshStarted = new Promise((resolve) => { resolveFreshStarted = resolve; });

    await page.route(`**/api/threads/${target.id}/chat**`, async (route) => {
      chatSeq += 1;
      const seq = chatSeq;
      const { response, json: data } = await fetchUnconditionalChat(route);
      if (seq === 2) {
        // Stale read started before Stop (with a different cutoff so installView replaces data.thread): still has active delegation.
        if (data.page) data.page.cutoff = `${data.page.cutoff || '0'}-stale`;
        data.thread.project_lead_delegation = {
          project_lead_thread_id: leadId,
          delegation_id: 'del-stale-1',
          status: 'active',
          target_finish: 'pr_built',
          target_finish_label: 'Edited PR',
          boundary_note: 'Ask before pushing',
          activated_at: '2026-12-14T01:00:00.000Z',
          updated_at: '2026-12-14T01:01:00.000Z',
          origin: 'chat',
        };
        resolveStaleStarted();
        await new Promise((resolve) => { releaseStaleChat = resolve; });
      } else if (seq === 3) {
        // Fresh read started by poll(true) after Stop: has null delegation, held so we can assert before it arrives.
        data.thread.project_lead_delegation = null;
        resolveFreshStarted();
        await new Promise((resolve) => { releaseFreshChat = resolve; });
      } else {
        data.thread.project_lead_delegation = active ? {
          project_lead_thread_id: leadId,
          delegation_id: 'del-stale-1',
          status: 'active',
          target_finish: 'pr_built',
          target_finish_label: 'Built PR',
          boundary_note: 'Ask before pushing',
          activated_at: '2026-12-14T01:00:00.000Z',
          origin: 'chat',
        } : null;
      }
      await fulfillChatJson(route, response, data);
    });

    await page.route(`**/api/threads/${target.id}/project-lead-delegation/stop`, async (route) => {
      active = false;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ok: true, already_stopped: false, delegation: { status: 'stopped', end_reason: 'user_stop' } }),
      });
    });

    await page.setViewportSize({ width: 1280, height: 800 });
    await thread(page, target.id);
    const bar = page.locator('.delegation-bar');
    await expect(bar).toBeVisible();

    // Trigger poll #2 and hold it in flight before pressing Stop.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await staleStarted;

    // Press Stop: banner hides immediately; poll(true) waits for poll #2 to finish.
    await bar.locator('.delegation-stop').click();
    await expect(bar).toBeHidden();

    // Release stale poll #2 (which still has active delegation); fresh poll #3 starts and is held.
    releaseStaleChat();
    await freshStarted;
    await page.waitForTimeout(100);
    await expect(bar).toBeHidden();

    // Release fresh poll #3; banner remains hidden.
    releaseFreshChat();
    await page.waitForTimeout(100);
    await expect(bar).toBeHidden();
  });

  test('long banner label (120 chars) and boundary note wrap without overlapping Stop or overflowing at 390x844 and 1280x800', { tag: '@firefox' }, async ({ page }) => {
    const target = await make('/tmp/work/wheelchair', 'Long banner wrapping');
    await settings({ project_leads: 'on' });
    const leadId = await leadFor('/tmp/work/wheelchair');
    const longLabel = 'Finish_120_chars_'.padEnd(120, 'x');
    const longBoundary = 'Do not merge to main or push branches until every single integration check and manual verification note is reviewed in full.';

    await page.route(`**/api/threads/${target.id}/chat**`, async (route) => {
      const { response, json: data } = await fetchUnconditionalChat(route);
      data.thread.project_lead_delegation = {
        project_lead_thread_id: leadId,
        delegation_id: 'del-long-1',
        status: 'active',
        target_finish: 'custom',
        target_finish_label: longLabel,
        boundary_note: longBoundary,
        activated_at: '2026-12-14T01:00:00.000Z',
        origin: 'chat',
      };
      await fulfillChatJson(route, response, data);
    });

    await page.setViewportSize({ width: 390, height: 844 });
    await thread(page, target.id);
    const bar = page.locator('.delegation-bar');
    await expect(bar).toBeVisible();

    const checkLayout = async (vpWidth) => {
      const metrics = await page.evaluate(() => {
        const targetEl = document.querySelector('.delegation-target');
        const boundaryEl = document.querySelector('.delegation-boundary');
        const stopEl = document.querySelector('.delegation-stop');
        const box = (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.x, y: r.y, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
        };
        const intersects = (a, b) => !(a.right <= b.x || a.x >= b.right || a.bottom <= b.y || a.y >= b.bottom);
        const t = box(targetEl);
        const b = box(boundaryEl);
        const s = box(stopEl);
        return {
          scrollWidth: document.documentElement.scrollWidth,
          clientWidth: document.documentElement.clientWidth,
          target: t,
          boundary: b,
          stop: s,
          targetIntersectsStop: intersects(t, s),
          boundaryIntersectsStop: intersects(b, s),
        };
      });
      expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
      expect(metrics.target.x).toBeGreaterThanOrEqual(0);
      expect(metrics.target.right).toBeLessThanOrEqual(vpWidth);
      expect(metrics.boundary.x).toBeGreaterThanOrEqual(0);
      expect(metrics.boundary.right).toBeLessThanOrEqual(vpWidth);
      expect(metrics.targetIntersectsStop).toBe(false);
      expect(metrics.boundaryIntersectsStop).toBe(false);
    };

    await checkLayout(390);
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(bar).toBeVisible();
    await checkLayout(1280);
  });

  test('full-page Followed threads dropdown wraps 120-char finish with 60-char word and 100-char boundary note at 1280x800', { tag: '@firefox' }, async ({ page }) => {
    const target = await make('/tmp/work/wheelchair', 'Full-page long finish');
    await settings({ project_leads: 'on' });
    const leadId = await leadFor('/tmp/work/wheelchair');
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
            id: target.id,
            title: 'Full-page long finish',
            delegation: {
              delegation_id: 'del-full-long-1',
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

    await page.setViewportSize({ width: 1280, height: 800 });
    await thread(page, leadId);
    await page.locator('.follow-toggle').click();
    const list = page.locator('.follow-list');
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
});
