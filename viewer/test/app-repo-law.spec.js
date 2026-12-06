'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const REPO = '/home/fake/Projects/starfall';
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });
const open = (page, project = REPO) => page.goto(`${ctx.server.url}/app/projects?machine=hub&project=${encodeURIComponent(project)}&tab=settings`);
const input = page => page.getByRole('textbox', { name: 'Repo law file path', exact: true });
const row = page => page.locator('#repo-law-box .repo-law-row');

async function mockSettings(page, initial = {}, extra = {}) {
  let saved = { ...initial }, rev = 1, calls = 0;
  await page.addInitScript(() => { const original = window.setInterval; window.__ticks = []; window.setInterval = (fn, ms, ...args) => { if (ms === 5000) window.__ticks.push(fn); return original(fn, ms, ...args); }; });
  await page.route('**/api/settings/revision', r => r.fulfill({ json: { settings: `boot:${rev}` } }));
  await page.route('**/api/settings/projects', r => { calls++; return r.fulfill({ json: { settings_revision: `boot:${rev}`, project_repo_law: saved, saved_dirs: [{ machine: 'hub', path: REPO }], ...extra } }); });
  return { get saved() { return saved; }, set saved(value) { saved = value; }, poll: async () => { rev++; await page.evaluate(() => window.__ticks.forEach(fn => fn())); await expect.poll(() => calls).toBeGreaterThan(1); } };
}
async function mockPut(page, state) {
  await page.route('**/api/settings/project-repo-law', r => {
    const { project, path } = r.request().postDataJSON();
    if (path && path.startsWith('../')) return r.fulfill({ status: 400, json: { error: 'Invalid repo law path' } });
    state.saved = { ...state.saved };
    if (path) state.saved[project] = path; else delete state.saved[project];
    return r.fulfill({ json: { project_repo_law: state.saved } });
  });
}

test('single repo saves and reloads', async ({ page }) => {
  const state = await mockSettings(page); await mockPut(page, state); await open(page);
  await input(page).fill('AGENTS.md'); await row(page).getByRole('button', { name: 'Save' }).click();
  await expect(row(page).getByRole('status')).toHaveText('Saved');
  await page.reload(); await expect(input(page)).toHaveValue('AGENTS.md');
  if (process.env.WC_REPO_LAW_SCREENSHOT) await page.screenshot({ path: process.env.WC_REPO_LAW_SCREENSHOT });
});
test('preserves draft across settings polls', async ({ page }) => {
  const state = await mockSettings(page, { [REPO]: 'old.md' }); await open(page);
  await input(page).fill('draft.md'); await state.poll(); await expect(input(page)).toHaveValue('draft.md');
});
test('queued saves do not erase newer typing', async ({ page }) => {
  await mockSettings(page); let release; const gate = new Promise(resolve => { release = resolve; }); let calls = 0;
  await page.route('**/api/settings/project-repo-law', async r => { calls++; if (calls === 1) await gate; await r.fulfill({ json: {} }); });
  try {
    await open(page); await input(page).fill('A.md'); await row(page).getByRole('button', { name: 'Save' }).click();
    await expect.poll(() => calls).toBe(1); await input(page).fill('B.md'); await row(page).getByRole('button', { name: 'Save' }).click();
    await input(page).fill('C.md'); release(); await expect.poll(() => calls).toBe(2);
    await expect(row(page).getByRole('status')).toHaveText('Saved'); await expect(input(page)).toHaveValue('C.md');
  } finally { release(); }
});
test('reset sends null and disables reset', async ({ page }) => {
  const state = await mockSettings(page, { [REPO]: 'AGENTS.md' }); await mockPut(page, state); await open(page);
  const request = page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/api/settings/project-repo-law'));
  await row(page).getByRole('button', { name: 'Reset' }).click();
  expect((await request).postDataJSON()).toEqual({ project: REPO, path: null });
  await expect(input(page)).toHaveValue(''); await expect(row(page).getByRole('button', { name: 'Reset' })).toBeDisabled();
});
test('shows validation error and retains draft', async ({ page }) => {
  const state = await mockSettings(page); await mockPut(page, state); await open(page);
  await input(page).fill('../outside.md'); await row(page).getByRole('button', { name: 'Save' }).click();
  await expect(row(page).locator('.note.bad')).toHaveText('Invalid repo law path'); await expect(input(page)).toHaveValue('../outside.md');
});
test('group members share settings with standalone projects', async ({ page }) => {
  const group = { id: 'group1', name: 'Group', machine: 'hub', primary: 'alpha', repos: [{ alias: 'alpha', path: `${REPO}/` }, { alias: 'beta', path: '/other/' }] };
  const state = await mockSettings(page, {}, { multi_repo_projects: [group] }); await mockPut(page, state); await open(page, 'multi:group1');
  await expect(row(page)).toHaveCount(2); await expect(row(page).first()).toContainText('alpha (primary)'); await expect(row(page).first()).toContainText(REPO);
  await expect(row(page).last()).toContainText('beta'); await expect(row(page).last()).toContainText('/other');
  await expect(page.locator('#repo-law-shared')).toHaveText("Each repository's setting is shared with its standalone project settings.");
  await page.getByRole('textbox', { name: 'Repo law file path for alpha' }).fill('RULES.md'); await row(page).first().getByRole('button', { name: 'Save' }).click();
  await expect(row(page).first().getByRole('status')).toHaveText('Saved'); await open(page); await expect(input(page)).toHaveValue('RULES.md');
});
