#!/usr/bin/env python3
"""T14: Starting branch in Projects settings. Run once from the repository root."""
import pathlib

files = {}


def read(name):
    if name not in files:
        files[name] = pathlib.Path(name).read_text(encoding='utf-8')
    return files[name]


def replace(name, old, new):
    text = read(name)
    count = text.count(old)
    assert count == 1, f'{name}: expected one match, found {count}: {old!r}'
    files[name] = text.replace(old, new)


JS = 'viewer/pages/projects.js'
HTML = 'viewer/pages/projects.html'
CSS = 'viewer/pages/views.css'
PICKER = 'viewer/pages/branch-picker.js'
SPEC = 'viewer/test/app-repo-law.spec.js'

# ---- the shared picker: tell the caller what it read --------------------------------------

replace(PICKER, """     onChange(value) {},      // the user picked or created a branch
""", """     onChange(value) {},      // the user picked or created a branch
     onLoad(data) {},         // optional: each read of the list; the GET /branches answer, or null
""")
replace(PICKER, """      if (held && answer) trigger.focus();
""", """      if (held && answer) trigger.focus();
      if (options.onLoad) options.onLoad(data);
""")

# ---- Projects -----------------------------------------------------------------------------

replace(JS, """  let repoLaw = {};
""", """  let repoLaw = {};
  let baseBranch = {};      // path -> starting branch, as last saved or read
""")
replace(JS, """      repoLaw = next.project_repo_law || {};
""", """      repoLaw = next.project_repo_law || {};
      baseBranch = next.project_base_branch || {};
""")
replace(JS, """    const others = [...new Set(catalog.list.filter((e) => e.path === selection.path && e.machine !== selection.machine).map((e) => machineName(e.machine)))];
    const hint = group ? "Each repository's setting is shared with its standalone project settings." : (others.length ? `Shared with ${others.join(', ')} (same path).` : '');
    $('repo-law-shared').hidden = !hint;
    $('repo-law-shared').textContent = hint;
  }
""", """    renderShared($('repo-law-shared'), catalog, group);
  }

  // Who else reads a setting that is kept by repository path.
  function renderShared(node, catalog, group) {
    const others = [...new Set(catalog.list.filter((e) => e.path === selection.path && e.machine !== selection.machine).map((e) => machineName(e.machine)))];
    const hint = group ? "Each repository's setting is shared with its standalone project settings." : (others.length ? `Shared with ${others.join(', ')} (same path).` : '');
    node.hidden = !hint;
    node.textContent = hint;
  }

  // ---- starting branch ------------------------------------------------------------------

  const baseBranchSaves = new Map();
  function baseBranchSaveOf(path) {
    // pending is undefined when nothing is being saved: null is a save that clears.
    if (!baseBranchSaves.has(path)) baseBranchSaves.set(path, { queue: Promise.resolve(), ticket: 0, pending: undefined, text: '', bad: false });
    return baseBranchSaves.get(path);
  }
  const savedBaseBranch = (path) => (Object.hasOwn(baseBranch, path) ? baseBranch[path] : null);
  let baseBranchRows = [];   // one { key, picker, status } per repository shown
  let baseBranchShown = '';

  function saveBaseBranch(key, branch) {
    const save = baseBranchSaveOf(key);
    const ticket = ++save.ticket;
    save.pending = branch;
    save.text = '';
    save.bad = false;
    renderBaseBranch(buildCatalog(threadIndex()));
    save.queue = save.queue.then(async () => {
      if (ticket !== save.ticket) return;
      inFlightProjectWrites += 1;
      writeGen += 1;
      try {
        const response = await fetch(`${API}/settings/project-base-branch`, {
          method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: key, branch }),
        }).catch(() => { throw new Error('Could not reach the hub.'); });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(body.detail || body.error || body.message || `http ${response.status}`);
        baseBranch = body.project_base_branch;
        if (ticket === save.ticket) save.text = 'Saved';
      } catch (e) {
        lastSettingsRev = null;
        if (ticket === save.ticket) { save.text = e.message; save.bad = true; }
      } finally {
        writeGen += 1;
        inFlightProjectWrites -= 1;
        if (ticket === save.ticket) save.pending = undefined;
      }
      refreshView();
    });
  }

  function baseBranchRow(repo, index, group) {
    const key = normPath(repo.path);
    const row = el('div', 'proj-verify-row base-branch-row');
    let labelledby = 'base-branch-heading';
    if (group) {
      const title = el('div', 'proj-verify-title');
      const alias = el('strong', '', repo.alias + (repo.alias === group.primary ? ' (primary)' : ''));
      alias.id = `base-branch-repo-${index}`;
      labelledby += ` ${alias.id}`;
      title.append(alias, el('span', 'proj-hint', key));
      row.append(title);
    }
    const fallback = el('p', 'proj-hint base-branch-default');
    fallback.hidden = true;
    const picker = window.BranchPicker.create(row, {
      labelledby,
      value: savedBaseBranch(key),
      useSetting: false,
      onChange: (branch) => saveBaseBranch(key, branch),
      onLoad: (data) => {
        fallback.hidden = !data;
        fallback.textContent = data ? `Repository default: ${data.default}` : '';
      },
    });
    const status = el('span', 'note');
    status.setAttribute('role', 'status');
    row.append(fallback, status);
    $('base-branch-box').append(row);
    picker.load(selection.machine, key);
    return { key, picker, status };
  }

  // The pickers live only while the Settings tab is open, so each visit reads the branches again.
  function renderBaseBranch(catalog) {
    const group = selectedGroup();
    // Which repositories a group has is not known before the settings are.
    const open = Boolean(selection) && tab === 'settings' && (!MR.isKey(selection.path) || Boolean(group));
    const repos = !open ? [] : group ? group.repos : [{ path: selection.path }];
    const shown = open ? JSON.stringify([selection.machine, group?.primary, repos.map((r) => [normPath(r.path), r.alias])]) : '';
    if (shown !== baseBranchShown) {
      baseBranchShown = shown;
      for (const { picker } of baseBranchRows) picker.destroy();
      $('base-branch-box').replaceChildren();
      baseBranchRows = repos.map((repo, index) => baseBranchRow(repo, index, group));
    }
    if (!open) return;
    for (const { key, picker, status } of baseBranchRows) {
      const save = baseBranchSaveOf(key);
      const value = save.pending === undefined ? savedBaseBranch(key) : save.pending;
      // Only on a change: setValue repaints an open list, under the user's pointer.
      if (picker.value !== value) picker.setValue(value);
      status.className = `note${save.bad ? ' bad' : ''}`;
      status.textContent = save.text;
    }
    renderShared($('base-branch-shared'), catalog, group);
  }
""")
replace(JS, """    renderRepoLaw(catalog);
    renderRemove(catalog);
""", """    renderBaseBranch(catalog);
    renderRepoLaw(catalog);
    renderRemove(catalog);
""")

replace(HTML, """<link rel="stylesheet" href="/wheelchair/assets/pages/settings.css">
""", """<link rel="stylesheet" href="/wheelchair/assets/pages/settings.css">
<link rel="stylesheet" href="/wheelchair/assets/pages/branch-picker.css">
""")
replace(HTML, """<script src="/wheelchair/assets/pages/projects.js" defer></script>
""", """<script src="/wheelchair/assets/pages/branch-picker.js" defer></script>
<script src="/wheelchair/assets/pages/projects.js" defer></script>
""")
replace(HTML, """      <section class="proj-verify" aria-labelledby="repo-law-heading">
""", """      <section class="proj-verify" aria-labelledby="base-branch-heading">
        <h2 id="base-branch-heading">Starting branch</h2>
        <p class="proj-hint">New threads start here and merge their work back here. Existing threads stay as they are.</p>
        <div id="base-branch-box" class="box proj-verify-box"></div>
        <p id="base-branch-shared" class="proj-hint" hidden></p>
      </section>
      <section class="proj-verify" aria-labelledby="repo-law-heading">
""")

replace(CSS, """.proj-verify-row .note:empty { display: none; }
""", """.proj-verify-row .note:empty { display: none; }
/* Starting branch: the shared picker, one row per repository, full width at every size. */
.proj-verify-row.base-branch-row { flex-direction: column; align-items: stretch; gap: 6px; }
.base-branch-row + .base-branch-row { border-top: 1px solid var(--line); }
.base-branch-row .proj-verify-title { margin-right: 0; }
.view .base-branch-row .branch-trigger { font-size: 13px; }
""")

# ---- tests --------------------------------------------------------------------------------

replace(SPEC, """'use strict';
const { test, expect } = require('@playwright/test');
""", """'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { api } = require('./helpers/app');
""")

files[SPEC] = read(SPEC) + r"""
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
  await branchField(page).click();
  await createBranch(page, 'hotfix');
  await expect.poll(savedBranches).toEqual({ [ALPHA]: 'hotfix' });
  await expect(branchField(page)).toHaveText('hotfix');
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

// The two states of the settings mockups at their sizes, for comparison by eye.
test('Projects: starting branch screenshots', async ({ page }) => {
  test.skip(!process.env.WC_SCREENSHOTS, 'set WC_SCREENSHOTS=<dir> to save the screenshots');
  const branches = ['main', 'dev', 'release', 'staging', 'testing', ...Array.from({ length: 32 }, (_, i) => `topic-${i}`)];
  serveBranches({ branches, create: () => ({ outcome: 'refused', code: 'no_push', message: "This machine's GitHub account can't push to this repository." }) });
  await knowProjects();
  await fs.mkdir(process.env.WC_SCREENSHOTS, { recursive: true });
  for (const [device, width] of [['phone', 390], ['desktop', 1200]]) {
    await page.setViewportSize({ width, height: 1000 });
    const shot = async (name) => {
      await page.locator('#base-branch-heading').evaluate(node => node.scrollIntoView({ block: 'center' }));
      await page.screenshot({ path: path.join(process.env.WC_SCREENSHOTS, `settings-${device}${name}.png`) });
    };
    await open(page, ALPHA);
    await branchField(page).click();
    await expect(page.locator('.branch-count')).toHaveText('Showing 5 of 37 branches · Search to find more');
    await shot('');
    await createBranch(page, 'dev');
    await expect(page.locator('.branch-error')).toBeVisible();
    await shot('-create');
  }
});
"""

for name, text in files.items():
    pathlib.Path(name).write_text(text, encoding='utf-8')
    print('changed', name)
