'use strict';

// Multi-repo projects in the app: a real viewer server, a fake machine service, and in front of
// it the machine's own multi-repo checks (machine/lib/multi-repo.js) over real git repositories.
// WC_SCREENSHOTS=<dir> also saves the three mockup screens at the mockups' sizes.
const fs = require('node:fs/promises');
const http = require('node:http');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { test, expect } = require('@playwright/test');
const { makeTemp } = require('../../test-support/run-dir');
const machineRepos = require('../../machine/lib/multi-repo.js');
const { freePort } = require('./helpers/server.js');
const { api } = require('./helpers/app.js');
const { startWorld, signIn } = require('./helpers/app-threads-world.js');

test.describe.configure({ mode: 'serial' });

const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, (error, stdout, stderr) => resolve({ ok: !error, stdout, stderr })));
const NAMES = ['api', 'web', 'shared'];
let ctx;
let front;
let root;   // holds the three repos, so one scan finds them
const repo = (name) => path.join(root, name);

// Answers the two multi-repo machine routes and passes everything else to the fake machine.
async function startFront(target) {
  const port = await freePort();
  const server = http.createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const send = (status, value) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
    if (request.url === '/v1/projects/validate-multi' || request.url === '/v1/projects/scan-folder') {
      try {
        const input = JSON.parse(body.toString('utf8'));
        return send(200, request.url.endsWith('validate-multi') ? await machineRepos.validate(input, run) : await machineRepos.scan(input));
      } catch (error) { return send(error.status || 500, { error: error.message }); }
    }
    const onward = http.request({ host: '127.0.0.1', port: target, path: request.url, method: request.method, headers: request.headers }, (answer) => {
      response.writeHead(answer.statusCode, answer.headers);
      answer.pipe(response);
    });
    onward.on('error', () => response.destroy());
    onward.end(body);
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { port, stop: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}

test.beforeAll(async () => {
  root = await fs.realpath(await makeTemp('multi-repo-ui-'));
  for (const name of NAMES) {
    await run('git', ['init', '-q', '-b', 'main', repo(name)]);
    await run('git', ['-C', repo(name), 'remote', 'add', 'origin', `https://github.com/acme/${name}.git`]);
  }
  ctx = await startWorld();
  front = await startFront(ctx.machine.port);
  await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: front.port, secret: ctx.machine.secret } }));
});
test.afterAll(async () => {
  await front?.stop();
  await ctx?.close();
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const groups = async () => (await api(ctx, '/multi-repo-projects')).body.multi_repo_projects;
async function clearGroups() {
  for (const g of await groups()) await api(ctx, `/multi-repo-projects/${g.id}`, { method: 'DELETE' });
}
async function makeGroup(name = 'Acme Platform', primary = 'api') {
  await clearGroups();
  const made = await api(ctx, '/multi-repo-projects', { method: 'POST', body: { machine: 'hub', name, primary, repos: NAMES.map((alias) => ({ alias, path: repo(alias) })) } });
  expect(made.status, JSON.stringify(made.body)).toBe(201);
  return made.body.project;
}
async function open(page, route) {
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}${route}`);
}
async function shot(page, name) {
  if (!process.env.WC_SCREENSHOTS) return;
  await fs.mkdir(process.env.WC_SCREENSHOTS, { recursive: true });
  await page.screenshot({ path: path.join(process.env.WC_SCREENSHOTS, name) });
}
const sheet = (page) => page.locator('dialog.mr-sheet');
const sheetAliases = (page) => sheet(page).locator('input.mr-alias').evaluateAll((all) => all.map((i) => i.value));

// A started multi-repo thread, with the checkout paths a real machine would have recorded.
async function makeThread(group, extra = {}) {
  const made = await ctx.make({ project: `multi:${group.id}`, title: 'Share notification preferences' });
  await ctx.patch(made.id, (t) => {
    t.worktree = '/tmp/workspace';
    t.primary_worktree = '/tmp/workspace/api';
    Object.assign(t, extra);
  });
  return made.id;
}
const PRS = ['shared', 'api', 'web'].map((alias, i) => ({ repo: alias, pr_url: `https://github.com/acme/${alias}/pull/${[41, 108, 204][i]}`, head: String(i + 1).repeat(40) }));
const doneCard = () => ({
  id: 'done-multi', kind: 'done', title: 'Notification preferences are ready', note: 'Built and verified across all three repositories.',
  can_do: ['Review the pull requests, then merge them in order: shared, api, web.'],
  left_as_is: ['Existing notification delivery and user settings are unchanged.'],
  prs: PRS, head: 'd'.repeat(40), at: new Date().toISOString(), created_at: new Date().toISOString(),
});

test.describe('Projects page', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test('creates a group by scanning a folder, then edits and deletes it', async ({ page }) => {
    await clearGroups();
    await open(page, '/app/projects');
    await expect(page.locator('#new-project-link')).toHaveClass(/\bprimary\b/);
    await expect(page.locator('#new-multi')).not.toHaveClass(/\bprimary\b/);
    await page.getByRole('button', { name: 'New multi-repo project' }).click();
    const dialog = sheet(page);
    await expect(dialog.getByRole('heading', { name: 'Create multi-repo project' })).toBeVisible();

    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Give the project a name.');
    await dialog.getByLabel('Project name').fill('Acme Platform');
    await dialog.getByLabel('Repository path').fill('relative/path');
    await dialog.getByRole('button', { name: 'Add repo' }).click();
    await expect(dialog.getByRole('alert')).toContainText('full path');
    await dialog.getByLabel('Repository path').fill(repo('api'));
    await dialog.getByRole('button', { name: 'Add repo' }).click();
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog.getByRole('alert')).toHaveText('Add at least 2 repos.');

    await dialog.getByRole('button', { name: 'Scan folder' }).click();
    await dialog.getByLabel('Folder to scan').fill(root);
    await dialog.getByRole('button', { name: 'Scan', exact: true }).click();
    await expect(dialog.locator('.mr-repo')).toHaveCount(3);
    expect((await sheetAliases(page)).sort()).toEqual(['api', 'shared', 'web']);
    await expect(dialog.getByRole('radio', { name: 'Make api primary' })).toBeChecked();
    await dialog.getByRole('radio', { name: 'Make web primary' }).check();
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog).toHaveCount(0);

    const [made] = await groups();
    expect(made).toMatchObject({ name: 'Acme Platform', machine: 'hub', primary: 'web' });
    await expect(page.locator('#project-name')).toHaveText('Acme Platform');
    await expect(page.locator('#side-projects .side-row.on .side-sub')).toContainText('3 repos');
    await expect(page.locator('#group-list li')).toHaveCount(3);
    await expect(page.locator('#group-list li', { has: page.getByText('Primary', { exact: true }) }).locator('strong')).toHaveText('web');
    expect(new URL(page.url()).searchParams.get('project')).toBe(`multi:${made.id}`);

    await page.getByRole('button', { name: 'Manage repos' }).click();
    await expect(dialog.getByRole('heading', { name: 'Edit multi-repo project' })).toBeVisible();
    await expect(dialog.getByLabel('Project name')).toHaveValue('Acme Platform');
    await expect(dialog.getByLabel('Machine')).toBeDisabled();
    await dialog.getByLabel('Project name').fill('Acme Suite');
    // The checkbox alone takes a repo out; the row goes with it, so click rather than uncheck.
    await expect(dialog.locator('.mr-repo button')).toHaveCount(0);
    await dialog.getByRole('checkbox', { name: 'Include shared' }).click();
    await expect(dialog.locator('.mr-repo')).toHaveCount(2);
    await dialog.getByLabel(`Alias for ${repo('web')}`).fill('frontend');
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator('#project-name')).toHaveText('Acme Suite');
    await expect(page.locator('#group-list li')).toHaveCount(2);
    expect((await groups())[0]).toMatchObject({ id: made.id, name: 'Acme Suite', primary: 'frontend' });

    await page.getByRole('button', { name: 'Delete group' }).click();
    const confirm = page.locator('#group-confirm');
    await expect(confirm).toContainText('repos on disk and existing threads are kept');
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    expect(await groups()).toHaveLength(1);
    await page.getByRole('button', { name: 'Delete group' }).click();
    await confirm.getByRole('button', { name: 'Delete group' }).click();
    await expect(page.locator('#project-head')).toBeHidden();
    await expect(page.locator('#side-projects')).not.toContainText('Acme Suite');
    expect(await groups()).toEqual([]);
    await expect(fs.stat(path.join(repo('web'), '.git'))).resolves.toBeTruthy();
  });

  test('a hub refusal stays in the sheet', async ({ page }) => {
    await makeGroup('Acme Platform');
    await open(page, '/app/projects');
    await page.getByRole('button', { name: 'New multi-repo project' }).click();
    const dialog = sheet(page);
    await dialog.getByLabel('Project name').fill('acme platform');
    for (const name of ['api', 'web']) {
      await dialog.getByLabel('Repository path').fill(repo(name));
      await dialog.getByLabel('Repository path').press('Enter');
    }
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog.getByRole('alert')).toContainText('name already exists');
    await expect(dialog.getByRole('button', { name: 'Create project' })).toBeEnabled();
    expect(await groups()).toHaveLength(1);
  });

  test('Work shows the repos and this group’s threads; Settings shows the primary repo’s tools', async ({ page }) => {
    const group = await makeGroup('Acme Platform', 'web');
    await makeThread(group, { slug: 'notification-preferences' });
    const other = await ctx.make({ project: '/tmp/other-project' });
    await ctx.patch(other.id, (t) => { t.slug = 'unrelated-work'; });
    ctx.machine.projectToolsReplies.read = { status: 200, body: {
      mode: 'tools', notice: null, repo: 'acme/web', default_branch: 'main',
      token: { project: repo('web'), baseline: { repo: 'acme/web', source_state: 'ok', branch: 'main', mode: '100644', oid: 'abc' }, key_revision: 1 },
      source: { state: 'ok', reason: null, document: { mcpServers: { webdb: { command: 'npx', args: ['webdb'] } } } },
      checks: {}, file_warnings: [], keys: ['WEB_KEY'], references: {}, reserved: { exact: [], prefixes: [] }, waiting: [], waiting_error: null,
    } };
    await open(page, `/app/projects?machine=hub&project=multi:${group.id}`);
    await expect(page.locator('#group-repos')).toBeVisible();
    await expect(page.locator('#project-path')).toHaveText('3 repositories');
    await expect(page.locator('#groups')).toContainText('notification-preferences');
    await expect(page.locator('#groups')).not.toContainText('unrelated-work');
    await expect(page.locator('body')).not.toContainText('multi:');
    await shot(page, 'projects-multi-repo-1280x800.png');

    await page.getByRole('tab', { name: 'Settings' }).click();
    const tools = page.locator('#project-tools');
    await expect(tools.locator('.mr-note')).toHaveText('Showing the tools and keys of the primary repo, web. Tools in the other repos are not loaded in multi-repo threads.');
    await expect(tools).toContainText('webdb');
    await expect(tools).toContainText('WEB_KEY');
    const reads = ctx.machine.calls.filter((c) => c.path === '/v1/project-tools/read');
    expect(reads.at(-1).body.path).toBe(repo('web'));
    await expect(page.locator('#remove-section')).toBeHidden();

    // All projects names the group, never its key.
    await page.locator('#side-projects .side-row', { hasText: 'All projects' }).click();
    await expect(page.locator('#groups')).toContainText('Acme Platform / notification-preferences');
    await expect(page.locator('#group-repos')).toBeHidden();
  });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the create sheet is a bottom sheet with no side scroll', { tag: '@firefox' }, async ({ page }) => {
    await clearGroups();
    await open(page, '/app/projects');
    await page.getByRole('button', { name: 'New multi-repo project' }).click();
    const dialog = sheet(page);
    await dialog.getByLabel('Project name').fill('Acme Platform');
    for (const name of NAMES) {
      await dialog.getByLabel('Repository path').fill(repo(name));
      await dialog.getByRole('button', { name: 'Add repo' }).click();
    }
    const box = await dialog.boundingBox();
    expect(box).toMatchObject({ x: 0, width: 390 });
    expect(Math.round(box.y + box.height)).toBe(844);
    expect(await dialog.evaluate((d) => d.querySelector('.mr-body').scrollWidth - d.querySelector('.mr-body').clientWidth)).toBeLessThanOrEqual(0);
    await expect(dialog.getByRole('button', { name: 'Create project' })).toBeInViewport();
    await page.evaluate(() => document.activeElement.blur());
    await shot(page, 'create-multi-repo-modal-390x844.png');
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
    expect(await groups()).toEqual([]);
  });

  test('a done card lists the pull requests in merge order; Try and Export are off', { tag: '@firefox' }, async ({ page }) => {
    const group = await makeGroup('Acme Platform', 'api');
    const id = await makeThread(group, { slug: 'notification-preferences' });
    await ctx.patch(id, (t) => { t.cards.push(doneCard()); });
    const tries = [];
    page.on('request', (r) => { if (new URL(r.url()).pathname.endsWith(`/threads/${id}/try`)) tries.push(r.method()); });
    await open(page, `/app/thread?id=${id}`);

    await expect(page.locator('#head .meta')).toContainText('Acme Platform / notification-preferences');
    await expect(page.locator('#head .mr-chips li')).toHaveText(['api · primary', 'web', 'shared']);
    await expect(page.locator('#head .mr-chips li.good')).toHaveText('api · primary');
    const card = page.locator('#chat .card-done');
    await expect(card.locator('.mr-pr a')).toHaveText(['shared #41 ↗', 'api #108 ↗', 'web #204 ↗']);
    await expect(card.locator('.mr-pr a').first()).toHaveAttribute('href', PRS[0].pr_url);
    await expect(card.locator('.mr-pr .badge')).toHaveText(['1 · Ready', '2 · Waiting', '3 · Waiting']);
    await expect(card.locator('.mr-pr-detail')).toHaveText(['Merge first · checks passed', 'After shared · checks passed', 'After api · checks passed']);
    await expect(card).toContainText('What you can do now');
    await expect(card).toContainText('Left as is');
    await expect(card.getByRole('link', { name: 'Review pull request' })).toHaveCount(0);

    await page.locator('#head-menu-toggle').click();
    const exporter = page.locator('#head').getByRole('button', { name: 'Export' });
    await expect(exporter).toBeDisabled();
    await expect(exporter).toHaveAttribute('title', 'Handoff is not supported for multi-repo threads yet');
    await expect(page.locator('#export-reason')).toHaveText('Handoff is not supported for multi-repo threads yet');
    await expect(page.getByRole('button', { name: 'Try it in my copy' })).toHaveCount(0);
    await expect(page.locator('body')).not.toContainText('multi:');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
    await card.evaluate((n) => window.scrollTo(0, n.getBoundingClientRect().top + window.scrollY - document.querySelector('.thread-head').getBoundingClientRect().bottom - 12));
    await shot(page, 'done-card-multi-pr-390x844.png');

    // A merge recorded while the page is open redraws the rows.
    await ctx.patch(id, (t) => { t.auto_merge_attempts = { ['d'.repeat(40)]: { outcome: 'started', merged: ['shared'], prs: PRS } }; });
    await expect(card.locator('.mr-pr .badge')).toHaveText(['1 · Merged', '2 · Ready', '3 · Waiting'], { timeout: 15000 });
    await ctx.patch(id, (t) => { t.cards.push({ id: 'merged-multi', kind: 'merged', title: 'Pull request merged', pr_url: PRS[1].pr_url, prs: PRS, at: new Date().toISOString(), created_at: new Date().toISOString() }); });
    const merged = page.locator('#chat .card-merged');
    await expect(merged.locator('a.btn')).toHaveText(['shared #41', 'api #108', 'web #204'], { timeout: 15000 });
    await expect(card.locator('.mr-pr .badge')).toHaveText(['1 · Merged', '2 · Merged', '3 · Merged']);
    expect(tries).toEqual([]);
  });

  test('with auto-merge off, a pull request merged by hand shows Merged and the next one Ready', async ({ page }) => {
    const group = await makeGroup('Acme Platform', 'api');
    const id = await makeThread(group, { slug: 'notification-preferences' });
    await ctx.patch(id, (t) => { t.cards.push(doneCard()); });
    await open(page, `/app/thread?id=${id}`);
    const badges = page.locator('#chat .card-done .mr-pr .badge');
    await expect(badges).toHaveText(['1 · Ready', '2 · Waiting', '3 · Waiting']);

    // The hub exposes pr_states only when they were read for the current done card's head.
    await ctx.patch(id, (t) => {
      t.pr_states = { [PRS[0].pr_url]: 'MERGED', [PRS[1].pr_url]: 'OPEN' };
      t.pr_states_head = doneCard().head;
    });
    await expect(badges).toHaveText(['1 · Merged', '2 · Ready', '3 · Waiting'], { timeout: 15000 });
    await expect(page.locator('#chat .card-merged')).toHaveCount(0);
  });

  test('a pull request closed without merging shows Closed, never Ready or checks passed', async ({ page }) => {
    const group = await makeGroup('Acme Platform', 'api');
    const id = await makeThread(group, { slug: 'notification-preferences' });
    await ctx.patch(id, (t) => { t.cards.push(doneCard()); });
    await open(page, `/app/thread?id=${id}`);
    const rows = page.locator('#chat .card-done .mr-pr');
    await expect(rows.locator('.badge')).toHaveText(['1 · Ready', '2 · Waiting', '3 · Waiting']);

    await ctx.patch(id, (t) => {
      t.pr_states = { [PRS[0].pr_url]: 'MERGED', [PRS[1].pr_url]: 'OPEN', [PRS[2].pr_url]: 'OPEN' };
      t.pr_states_head = doneCard().head;
    });
    await expect(rows.locator('.badge')).toHaveText(['1 · Merged', '2 · Ready', '3 · Waiting'], { timeout: 15000 });
    // Closing it changes no merged repo, and the open page must still redraw.
    await ctx.patch(id, (t) => { t.pr_states[PRS[1].pr_url] = 'CLOSED'; });
    await expect(rows.locator('.badge')).toHaveText(['1 · Merged', '2 · Closed', '3 · Waiting'], { timeout: 15000 });
    await expect(rows.nth(1).locator('.badge')).toHaveClass('badge bad');
    await expect(rows.nth(1).locator('.mr-pr-detail')).toHaveText('Closed on GitHub');
    await expect(rows.nth(1)).not.toContainText(/Ready|checks passed/);
  });
});

test.describe('desktop thread, list and New thread', () => {
  test.use({ viewport: { width: 1280, height: 900 } });

  test('Try is shown off with its reason, and diagrams open from the primary checkout', async ({ page }) => {
    const group = await makeGroup();
    const id = await makeThread(group, { slug: 'plan' });
    await ctx.patch(id, (t) => { t.cards.push({ id: 'art', kind: 'artifact', title: 'The flow', plan: 'plan', artifact: 'flow', format: 'html', at: new Date().toISOString(), created_at: new Date().toISOString() }); });
    await page.route('**/wheelchair/artifact-html*', (route) => route.fulfill({ contentType: 'text/html', body: '<p>flow</p>' }));
    await open(page, `/app/thread?id=${id}`);
    const tryButton = page.getByRole('button', { name: 'Try it in my copy' });
    await expect(tryButton).toBeDisabled();
    await expect(tryButton).toHaveAttribute('title', 'Try is not supported for multi-repo threads yet');
    await expect(page.getByText('Try is not supported for multi-repo threads yet')).toBeVisible();
    const wanted = '/tmp/workspace/api/docs/plans/plan/artifacts/flow.html';
    const src = await page.locator('#chat iframe').first().getAttribute('src');
    expect(new URL(src, page.url()).searchParams.get('path')).toBe(wanted);

    await page.goto(`${ctx.server.url}/app/picture?thread=${id}&card=art`);
    const full = page.locator('iframe').first();
    await expect(full).toHaveAttribute('src', /artifact-html/);
    expect(new URL(await full.getAttribute('src'), page.url()).searchParams.get('path')).toBe(wanted);
  });

  test('New thread offers the group with its count and starts a thread in it', async ({ page }) => {
    const group = await makeGroup();
    await open(page, '/app/new');
    const picker = page.locator('#nt-project');
    await expect(picker.locator(`option[value="multi:${group.id}"]`)).toHaveText('Acme Platform · 3 repos');
    await picker.selectOption(`multi:${group.id}`);
    await expect(page.locator('#nt-group .badge')).toHaveText('3 repos');
    await expect(page.locator('#nt-group')).toContainText('api (primary), web, shared');
    await expect(page.locator('#nt-import')).toBeDisabled();
    const posted = page.waitForRequest((r) => r.method() === 'POST' && new URL(r.url()).pathname === '/wheelchair/api/threads');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    expect((await posted).postDataJSON()).toMatchObject({ project: `multi:${group.id}`, machine: 'hub' });
    await page.waitForURL(/\/app\/thread\?id=/);
    await expect(page.locator('#head .mr-chips li')).toHaveCount(3);
  });

  test('New thread creates a group and selects it', async ({ page }) => {
    await clearGroups();
    await open(page, '/app/new');
    await expect(page.locator('#new-form #nt-new-multi')).toHaveCount(0);
    if (await page.locator('#setup-body').isHidden()) await page.locator('#setup-toggle').click();
    await page.getByRole('tab', { name: 'Multi-repo' }).click();
    await page.locator('#panel-multi').getByRole('button', { name: 'New multi-repo project' }).click();
    const dialog = sheet(page);
    await dialog.getByLabel('Project name').fill('Made here');
    for (const name of ['web', 'shared']) {
      await dialog.getByLabel('Repository path').fill(repo(name));
      await dialog.getByRole('button', { name: 'Add repo' }).click();
    }
    await dialog.getByRole('button', { name: 'Create project' }).click();
    await expect(dialog).toHaveCount(0);
    const [made] = await groups();
    await expect(page.locator('#nt-project')).toHaveValue(`multi:${made.id}`);
    await expect(page.locator('#nt-group .badge')).toHaveText('2 repos');
  });

  test('the thread list groups under the group’s name and pins its project lead', async ({ page }) => {
    const group = await makeGroup('Listed Group');
    await makeThread(group);
    await page.route('**/wheelchair/api/project-lead', (route) => route.fulfill({ json: { on: true } }));
    await open(page, '/app/threads');
    await expect(page.locator('#list .group-label', { hasText: 'Listed Group' })).toHaveCount(1);
    await expect(page.locator('#list .lead-row a', { hasText: 'Listed Group lead' })).toBeVisible();
    await expect(page.locator('#list')).not.toContainText('multi:');
    // A rename reaches the list; a deleted group keeps the name its threads carry.
    await api(ctx, `/multi-repo-projects/${group.id}`, { method: 'PUT', body: { name: 'Renamed Group' } });
    await expect(page.locator('#list .group-label', { hasText: 'Renamed Group' })).toHaveCount(1, { timeout: 15000 });
    await clearGroups();
    await expect(page.locator('#list .group-label', { hasText: 'Listed Group' }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.locator('#list')).not.toContainText('multi:');
  });

  test('Settings names the group in a template’s scope and follows a rename and a delete', async ({ page }) => {
    const group = await makeGroup('Acme Platform');
    const made = await api(ctx, '/settings/templates', { method: 'POST', body: { name: 'Group rules', role: 'worker', scope: `multi:${group.id}`, switches: { save_every_step: false, full_tests_before_done: false, packages: 'ask', unsettled: 'ask' }, text: 'Be careful.' } });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    await open(page, '/app/settings#behavior');
    await page.locator('.tpl-item', { hasText: 'Group rules' }).click();
    const chosen = page.locator('#tscope option:checked');
    await expect(chosen).toHaveText('Acme Platform only');
    await api(ctx, `/multi-repo-projects/${group.id}`, { method: 'PUT', body: { name: 'Acme Renamed' } });
    await expect(chosen).toHaveText('Acme Renamed only', { timeout: 20000 });
    await clearGroups();
    await expect(chosen).toHaveText('A deleted multi-repo project (project no longer listed)', { timeout: 20000 });
  });
});
