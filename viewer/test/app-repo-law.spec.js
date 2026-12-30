'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { api } = require('./helpers/app');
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

test('Projects: the settings sections come in the mockups’ order', async ({ page }) => {
  await mockSettings(page); await open(page);
  await expect(page.locator('#panel-settings > section.proj-verify > h2')).toHaveText(['Linear', 'Verification default', 'Starting branch', 'Repo law file', 'PR checks wait']);
});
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

// ---- Starting branch: the real hub and settings; the fake machine answers for GitHub ---------

const ALPHA = '/home/fake/code/alpha';
const BETA = '/home/fake/code/beta';
const MAIN_DEFAULT = 'Repository default (main)';

// The machine's two branch answers (machine/lib/branches.js list and create). Returns the creates.
function serveBranches({ branches = ['main', 'dev', 'release'], create, gate } = {}) {
  const created = [];
  ctx.machine.branchAnswer = async (route, input) => {
    if (route === '/v1/branches') {
      await gate;
      return { status: 200, body: { default: 'main', branches: [...branches] } };
    }
    created.push(input);
    return { status: 200, body: create ? create(input) : { outcome: 'created', name: input.name, commit: 'a'.repeat(40) } };
  };
  return created;
}
async function knowProjects() {
  ctx.machine.projects = { found: [{ name: 'alpha', path: ALPHA }] };
  await api(ctx, '/settings/preferences', { method: 'PUT', body: { default_project_folder: '~/code' } });
}
const saveBranch = (project, branch) => api(ctx, '/settings/project-base-branch', { method: 'PUT', body: { project, branch } });
const savedBranches = async () => (await api(ctx, '/settings/projects')).body.project_base_branch;
const branchRows = (page) => page.locator('#base-branch-box .base-branch-row');
const branchField = (page, alias = '') => page.getByRole('button', { name: new RegExp(`^Starting branch ${alias}`) });
const option = (page, name) => page.getByRole('listbox', { name: 'Branches' }).getByRole('option', { name, exact: true });
async function createBranch(page, name) {
  await page.getByRole('button', { name: 'Create a branch…' }).click();
  await page.getByRole('textbox', { name: 'Branch name' }).fill(name);
  await page.getByRole('button', { name: 'Create', exact: true }).click();
}

test('Projects: the saved starting branch shows at once, is changed and cleared', async ({ page }) => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  serveBranches({ gate });
  await knowProjects();
  await saveBranch(ALPHA, 'dev');
  try {
    await open(page, ALPHA);
    await expect(branchField(page)).toHaveText('dev');
  } finally { release(); }
  await expect(branchRows(page).locator('.base-branch-default')).toHaveText('Repository default: main');
  await branchField(page).click();
  await option(page, 'release').click();
  await expect(branchRows(page).getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  expect(await savedBranches()).toEqual({ [ALPHA]: 'release' });
  await page.reload();
  await expect(branchField(page)).toHaveText('release');
  await branchField(page).click();
  await option(page, MAIN_DEFAULT).click();
  await expect(branchRows(page).getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect(branchField(page)).toHaveText(MAIN_DEFAULT);
  expect(await savedBranches()).toEqual({});
});

test('Projects: a created branch is saved as the starting branch', async ({ page }) => {
  const created = serveBranches();
  await knowProjects();
  await open(page, ALPHA);
  // The repository default line gives way to the create form, and returns with Cancel.
  const fallback = branchRows(page).locator('.base-branch-default');
  await expect(fallback).toBeVisible();
  await branchField(page).click();
  await page.getByRole('button', { name: 'Create a branch…' }).click();
  await expect(fallback).toBeHidden();
  await branchRows(page).getByRole('button', { name: 'Cancel' }).click();
  await expect(fallback).toBeVisible();
  await branchField(page).click();
  await createBranch(page, 'hotfix');
  await expect.poll(savedBranches).toEqual({ [ALPHA]: 'hotfix' });
  await expect(branchField(page)).toHaveText('hotfix');
  await expect(fallback).toBeVisible();
  expect(created).toEqual([{ project: ALPHA, name: 'hotfix', from: 'main' }]);
});

test('Projects: a refused save says why and shows the saved branch again', async ({ page }) => {
  serveBranches();
  await knowProjects();
  await saveBranch(ALPHA, 'dev');
  await page.route('**/api/settings/project-base-branch', r => r.fulfill({ status: 500, json: { error: 'Could not write settings' } }));
  await open(page, ALPHA);
  await branchField(page).click();
  await option(page, 'release').click();
  await expect(branchRows(page).locator('.note.bad')).toHaveText('Could not write settings');
  await expect(branchField(page)).toHaveText('dev');
});

test('Projects: each member row saves, clears and creates its own starting branch', async ({ page }) => {
  serveBranches();
  await knowProjects();
  await saveBranch(ALPHA, 'dev');
  const file = path.join(ctx.state, 'settings.json');
  const stored = JSON.parse(await fs.readFile(file, 'utf8'));
  stored.multi_repo_projects = [{ id: 'group1', name: 'Group', machine: 'hub', primary: 'alpha', repos: [{ alias: 'alpha', path: ALPHA }, { alias: 'beta', path: BETA }] }];
  await fs.writeFile(file, JSON.stringify(stored));
  await open(page, 'multi:group1');
  await expect(branchRows(page)).toHaveCount(2);
  await expect(branchField(page, 'alpha')).toHaveText('dev');
  await expect(branchField(page, 'beta')).toHaveText(MAIN_DEFAULT);
  await expect(page.locator('#base-branch-shared')).toHaveText("Each repository's setting is shared with its standalone project settings.");

  await branchField(page, 'beta').click();
  await option(page, 'release').click();
  await expect.poll(savedBranches).toEqual({ [ALPHA]: 'dev', [BETA]: 'release' });
  await branchField(page, 'alpha').click();
  await option(page, MAIN_DEFAULT).click();
  await expect.poll(savedBranches).toEqual({ [BETA]: 'release' });
  await branchField(page, 'alpha').click();
  await createBranch(page, 'hotfix');
  await expect.poll(savedBranches).toEqual({ [ALPHA]: 'hotfix', [BETA]: 'release' });

  await open(page, BETA);
  await expect(branchRows(page)).toHaveCount(1);
  await expect(branchField(page)).toHaveText('release');
});
