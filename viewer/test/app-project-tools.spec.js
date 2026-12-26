'use strict';

// The Project tools section of Projects, against a real viewer server whose hub routes for the
// picker and /project-tools/* are stubbed in the page (page.route), recording request bodies.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { makeDir, startServer } = require('./helpers/server.js');
const { runDir } = require('../../test-support/run-dir');
const { openPage } = require('./helpers/app-views-setup.js');

let context;
test.beforeAll(async () => {
  const state = await makeDir('app-project-tools-state-');
  await fs.writeFile(path.join(state, 'projects.json'), JSON.stringify([]));
  const server = await startServer({ stateDir: state });
  context = { state, server };
});
test.afterAll(async () => { await context.server.stop(); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

const SERVERS = () => ({
  db: { command: 'npx', args: ['-y', 'db-mcp'], env: { DB_TOKEN: '${DB_TOKEN}', MODE: 'ro' }, timeout: 5 },
  web: {
    type: 'http', url: 'https://x.example/mcp', extra: true,
    headers: { Authorization: 'Bearer ${API_KEY}', 'X-Weird': 'a ${A} b ${B}', 'X-Plain': '1' },
  },
});
const UNITY = { id: 'unity', name: 'MCP for Unity', description: 'Connect to Unity', default_server_name: 'unity', match: { kind: 'stdio', args_include: ['mcp-for-unity'] }, prep: true, setup: { text: 'Install the package.', link_label: 'Setup instructions', link_url: 'https://example.com/setup' } };
const readBody = (over = {}) => ({
  mode: 'tools', notice: null, repo: 'o/n', default_branch: 'main',
  token: { project: '/p', baseline: { repo: 'o/n', source_state: 'ok', branch: 'main', mode: '100644', oid: 'abc' }, key_revision: 1 },
  source: { state: 'ok', reason: null, document: { other: 1, mcpServers: SERVERS() } },
  builtin_tools: [UNITY],
  checks: {}, file_warnings: [], keys: ['API_KEY'],
  references: { DB_TOKEN: ['db'], API_KEY: ['web', 'other-tool'] },
  reserved: { exact: ['PATH'], prefixes: ['GIT_'] },
  waiting: [], waiting_error: null,
  ...over,
});

// Stubs the picker and /project-tools/*; `replies` queues [status, body] for save/remove-key.
async function stub(page, { read = readBody(), replies = [], gate = null, unity = [], unityGate = null, winStatus = null, keyStatus = null, location = null } = {}) {
  const calls = { read: [], save: [], remove: [], unity: [], builtinPrep: [], legacyUnityPrep: [], status: [], statusAt: [], keyStatus: [] };
  await page.route('**/wheelchair/api/sessions', route => route.fulfill({ json: [{ machine: 'hub', hub: true, reachable: true, sessions: [] }] }));
  let latest = typeof read === 'object' ? read : readBody();
  await page.route('**/wheelchair/api/new-thread*', (route) => route.fulfill({ json: {
    machine: 'hub', machines: ['hub', 'node-2'], default_folder: '/tmp', saved: [], found: [{ name: 'alpha', path: '/tmp/proj-alpha' }, { name: 'beta', path: '/tmp/proj-beta' }], previous: [] } }));
  await page.route('**/wheelchair/api/project-tools/*', async (route) => {
    const kind = new URL(route.request().url()).pathname.split('/').pop();
    const body = JSON.parse(route.request().postData() || '{}');
    if (kind === 'read') {
      calls.read.push(body);
      const out = typeof read === 'function' ? await read(calls.read.length, body) : read;
      return Array.isArray(out) ? route.fulfill({ status: out[0], json: out[1] }) : route.fulfill({ json: out });
    }
    if (kind === 'godot-location') { const out = await location(body); return route.fulfill({ status: out[0], json: out[1] }); }
    if (kind === 'key-status') { calls.keyStatus.push(body); if (keyStatus) { const out = await keyStatus(calls.keyStatus.length, body); return Array.isArray(out) ? route.fulfill({ status: out[0], json: out[1] }) : route.fulfill({ json: out }); } return route.fulfill({ json: { key_revision: latest.key_revision ?? latest.token?.key_revision ?? 1, keys: latest.keys || [], key_info: latest.key_info || [], folder_tools: latest.folder_tools || { rows: [], notes: [] } } }); }
    if (kind === 'windows-status') {
      calls.status.push(body); calls.statusAt.push(Date.now());
      const out = winStatus ? await winStatus(calls.status.length, body) : null;
      const status = {};
      for (const t of body.tools) status[t.id] = { state: 'reachable' };
      if (Array.isArray(out)) return out[1] === null ? route.abort() : route.fulfill({ status: out[0], json: out[1] });
      return route.fulfill({ json: out || { wsl: true, status } });
    }
    if (kind === 'unity-prep' || kind === 'builtin-prep') { calls.unity.push(body); (kind === 'builtin-prep' ? calls.builtinPrep : calls.legacyUnityPrep).push(body); if (unityGate && !body.poll) await unityGate; const out = unity.shift() || { command: 'uvx' }; if (Array.isArray(out)) return out[1] === null ? route.abort() : route.fulfill({ status: out[0], json: out[1] }); return route.fulfill({ json: { ...out, ...(out.command ? { entry: { command: out.command, args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio'] } } : {}) } }); }
    (kind === 'save' ? calls.save : calls.remove).push(body);
    if (gate) await gate;
    const [status, json] = replies.shift() || [200, { outcome: 'saved', key_revision: 1, keys: ['API_KEY'], warnings: [] }];
    if (json === null) return route.abort();
    if (status === 200 && json.keys) latest = { ...latest, keys: json.keys, key_revision: json.key_revision };
    return route.fulfill({ status, json });
  });
  return calls;
}
async function open(page, opts) {
  const calls = await stub(page, opts);
  await openPage(page, context, '/app/projects?machine=hub&project=%2Ftmp%2Fproj-alpha&tab=settings');
  await expect(page.locator('.pt-keys')).toBeVisible();
  return calls;
}
const tool = (page, name) => page.locator(`.pt-tool[data-tool="${name}"]`);
const keyRow = (page, name) => page.locator(`.pt-key[data-key="${name}"]`);
const noSideScroll = async (page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
};

test.use({ viewport: { width: 1280, height: 900 } });

test('shows tools, key status, skip reasons, key warnings, waiting pull requests and notes', async ({ page }) => {
  await open(page, { read: readBody({
    checks: { db: { skip: ['Codex: command too long'], keys: ['DB_TOKEN'], key_warnings: ['needs DB_TOKEN, not set on this machine'] } },
    file_warnings: ['project tools skipped on Codex: .mcp.json is too large to pass on the command line'],
    waiting: [{ number: 12, url: 'https://github.com/o/n/pull/12', title: 'Add search', branch: 'wc-tools/abc' }],
    waiting_error: null,
  }) });
  await expect(page.locator('.pt-picker')).toHaveCount(0);
  await expect(tool(page, 'db')).toContainText('npx -y db-mcp');
  await expect(tool(page, 'db')).toContainText('command');
  await expect(tool(page, 'db')).toContainText('MODE = ro');
  await expect(tool(page, 'db').locator('.pt-chip.unset')).toHaveText('not set');
  await expect(tool(page, 'db')).toContainText('Codex: command too long');
  await expect(tool(page, 'db')).toContainText('needs DB_TOKEN, not set on this machine');
  await expect(tool(page, 'web')).toContainText('https://x.example/mcp');
  await expect(tool(page, 'web')).toContainText('web address');
  await expect(tool(page, 'web').locator('.pt-chip.set')).toHaveText('set');
  await expect(tool(page, 'web')).toContainText('edit in the file');
  await expect(page.locator('.pt-warn').first()).toContainText('too large');
  await expect(page.locator('.pt-waiting a')).toHaveAttribute('href', 'https://github.com/o/n/pull/12');
  await expect(page.getByText('Waiting to merge')).toBeVisible();
  await expect(page.getByText("don't include these")).toBeVisible();
  await expect(page.getByText("Antigravity agents don't get tools that use ${...}")).toBeVisible();
  await expect(page.getByText('another machine running this project needs its own keys')).toBeVisible();
  await expect(keyRow(page, 'API_KEY')).toContainText('used by web, other-tool');
  await expect(keyRow(page, 'DB_TOKEN')).toContainText('not set');
});

test('waiting_error is shown as a sentence', async ({ page }) => {
  await open(page, { read: readBody({ waiting_error: 'gh is not logged in' }) });
  await expect(page.getByText("couldn't check for waiting pull requests: gh is not logged in")).toBeVisible();
});

test('editing a URL keeps an unrepresentable header and unknown fields verbatim, then shows the PR link', async ({ page }) => {
  const calls = await open(page, { replies: [[200, { outcome: 'opened', key_revision: 1, keys: ['API_KEY'], pr_url: 'https://github.com/o/n/pull/99', warnings: ['web: something to know'] }]] });
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await expect(page.getByText('X-Weird = a ${A} b ${B}')).toBeVisible();
  await page.getByLabel('URL', { exact: true }).fill('https://y.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status a')).toHaveAttribute('href', 'https://github.com/o/n/pull/99');
  await expect(page.locator('.pt-status')).toContainText('New threads get the change once it is merged');
  await expect(page.locator('.pt-status')).toContainText('web: something to know');
  expect(calls.save).toHaveLength(1);
  const sent = calls.save[0];
  expect(sent.machine).toBe('hub');
  expect(sent.path).toBe('/tmp/proj-alpha');
  expect(sent.token.key_revision).toBe(1);
  expect(sent.keys).toEqual({});
  const want = SERVERS();
  want.web.url = 'https://y.example/mcp';
  expect(sent.tools).toEqual(want);
  expect(sent.tools.web.headers['X-Weird']).toBe('a ${A} b ${B}');
  expect(sent.tools.web.extra).toBe(true);
  expect(calls.read).toHaveLength(2);   // reloaded after opened
});

test('an unchanged form sends tools null, and changing kind is refused with a read-only header', async ({ page }) => {
  const calls = await open(page, { replies: [[400, { outcome: 'refused', reason: 'nothing to save' }]] });
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('Kind', { exact: true }).selectOption('command');
  await expect(page.getByRole('alert').filter({ hasText: "Can't change the kind" })).toBeVisible();
  await expect(page.getByLabel('Kind', { exact: true })).toHaveValue('http');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.locator('#pt-save')).toBeDisabled();
  expect(calls.save).toHaveLength(0);
});

test('adding and removing keys rebuilds the Keys list while an unsaved tool edit stays', async ({ page }) => {
  const calls = await open(page, { replies: [
    [200, { outcome: 'saved', key_revision: 2, keys: ['API_KEY', 'DB_TOKEN'], warnings: [] }],
    [200, { outcome: 'saved', key_revision: 3, keys: ['API_KEY', 'DB_TOKEN', 'NEWK'], warnings: [] }],
    [200, { outcome: 'removed', key_revision: 4, keys: ['DB_TOKEN', 'NEWK'] }],
    [200, { outcome: 'removed', key_revision: 5, keys: ['DB_TOKEN'] }],
  ] });
  // an unsaved tool edit
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://z.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(tool(page, 'web')).toContainText('https://z.example/mcp');

  await page.getByLabel('Value for DB_TOKEN').fill('s3cret');
  await page.getByRole('button', { name: 'Set DB_TOKEN' }).click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save[0]).toMatchObject({ tools: null, keys: { DB_TOKEN: 's3cret' } });
  await expect(keyRow(page, 'DB_TOKEN').locator('.pt-chip')).toHaveText('set');
  await expect(tool(page, 'db').locator('.pt-chip.set')).toHaveText('set');

  await page.getByLabel('New key name').fill('NEWK');
  await page.getByLabel('New key value').fill('v');
  await page.getByRole('button', { name: 'Add a key' }).click();
  await expect(keyRow(page, 'NEWK')).toContainText('not used on main');
  expect(calls.save[1].token.key_revision).toBe(2);   // the revision from the first reply
  expect(calls.save[1].tools).toBeNull();
  await expect(page.getByLabel('New key value')).toHaveValue('');

  // remove a key the baseline references: stays as not set; confirmation names its tools
  await keyRow(page, 'API_KEY').getByRole('button', { name: 'Remove API_KEY' }).click();
  await expect(keyRow(page, 'API_KEY')).toContainText('Tools on main using it: web, other-tool');
  await expect(keyRow(page, 'API_KEY')).toContainText('Waiting pull requests may need it too');
  await page.getByRole('button', { name: 'Yes, remove API_KEY' }).click();
  await expect(keyRow(page, 'API_KEY').locator('.pt-chip')).toHaveText('not set');
  expect(calls.remove[0]).toMatchObject({ name: 'API_KEY', machine: 'hub' });
  expect(calls.remove[0].token.key_revision).toBe(3);

  // remove an unused key: disappears
  await keyRow(page, 'NEWK').getByRole('button', { name: 'Remove NEWK' }).click();
  await page.getByRole('button', { name: 'Yes, remove NEWK' }).click();
  await expect(keyRow(page, 'NEWK')).toHaveCount(0);

  // the unsaved edit and the baseline are still there
  await expect(tool(page, 'web')).toContainText('https://z.example/mcp');
  await expect(page.locator('#pt-save')).toBeEnabled();
  expect(calls.read).toHaveLength(1);
});

test('add a tool, edit one keeping unknown fields, remove one with a confirmation', async ({ page }) => {
  const calls = await open(page);
  // reserved key name, duplicate name, header warning
  await page.locator('#pt-add').click();
  await page.getByLabel('Name', { exact: true }).fill('db');
  await page.getByLabel('Command', { exact: true }).fill('node');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'already a tool called db' })).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('fresh');
  await page.getByRole('button', { name: 'Add a setting' }).click();
  await page.getByLabel('Setting name').fill('PATH');
  await page.getByLabel('Setting kind').selectOption('key');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.getByRole('alert').filter({ hasText: "can't be set here: it would change how the agent itself runs" })).toBeVisible();
  await page.getByLabel('Setting name').fill('FRESH_KEY');
  await page.getByLabel('Arguments, one per line').fill('one\ntwo\n');
  await page.getByLabel('Value for the new key').fill('v1');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(tool(page, 'fresh')).toContainText('node one two');
  await expect(tool(page, 'fresh').locator('.pt-chip.unset')).toHaveText('not set');

  // header warning shows at once on a web-address form
  await page.locator('#pt-add').click();
  await page.getByLabel('Kind', { exact: true }).selectOption('http');
  await expect(page.getByText('Codex takes a header only when')).toBeHidden();
  await page.getByRole('button', { name: 'Add a header' }).click();
  await expect(page.getByText("Codex takes a header only when it is plain text, ${NAME} or Bearer ${NAME}. Claude may read some credential-like names as empty in headers, so check the tool signs in.")).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();

  // edit db: args and a plain setting; the unknown `timeout` field and the key setting stay
  await tool(page, 'db').getByRole('button', { name: 'Edit db' }).click();
  await page.getByLabel('Arguments, one per line').fill('-y\nother-mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();

  // remove web, with a confirmation
  await tool(page, 'web').getByRole('button', { name: 'Remove web' }).click();
  await expect(tool(page, 'web')).toContainText('Remove web?');
  await tool(page, 'web').getByRole('button', { name: 'Cancel' }).click();
  await expect(tool(page, 'web')).toBeVisible();
  await tool(page, 'web').getByRole('button', { name: 'Remove web' }).click();
  await page.getByRole('button', { name: 'Yes, remove web' }).click();
  await expect(tool(page, 'web')).toHaveCount(0);

  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save[0].tools).toEqual({
    db: { command: 'npx', args: ['-y', 'other-mcp'], env: { DB_TOKEN: '${DB_TOKEN}', MODE: 'ro' }, timeout: 5 },
    fresh: { command: 'node', args: ['one', 'two'], env: { FRESH_KEY: '${FRESH_KEY}' } },
  });
  expect(calls.save[0].keys).toEqual({ FRESH_KEY: 'v1' });
});

test('a header with a key keeps its text before the key', async ({ page }) => {
  const calls = await open(page);
  await page.locator('#pt-add').click();
  await page.getByLabel('Name', { exact: true }).fill('api');
  await page.getByLabel('Kind', { exact: true }).selectOption('http');
  await page.getByLabel('URL', { exact: true }).fill('https://a.example/mcp');
  await page.getByRole('button', { name: 'Add a header' }).click();
  await page.getByLabel('Header name').fill('Authorization');
  await page.getByLabel('Header kind').selectOption('key');
  await page.getByLabel('Text before the key').fill('Bearer ');
  await page.getByLabel('Key name', { exact: true }).fill('API_KEY');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save[0].tools.api).toEqual({ type: 'http', url: 'https://a.example/mcp', headers: { Authorization: 'Bearer ${API_KEY}' } });
  expect(calls.save[0].keys).toEqual({});
});

for (const [label, reply, check] of [
  ['pr_failed', [200, { outcome: 'pr_failed', key_revision: 1, keys: ['API_KEY'], branch: 'wc-tools/abc123', compare_url: 'https://github.com/o/n/compare/main...wc-tools/abc123?expand=1', error: 'gh: rate limited' }],
    async (page) => {
      await expect(page.locator('.pt-status')).toContainText('gh: rate limited');
      await expect(page.locator('.pt-status')).toContainText('wc-tools/abc123');
      await expect(page.locator('.pt-status a')).toHaveAttribute('href', /compare\/main\.\.\.wc-tools\/abc123/);
    }],
  ['failed', [502, { outcome: 'failed', key_revision: 2, keys: ['API_KEY', 'NEWK'], error: 'could not push' }],
    async (page) => { await expect(page.locator('.pt-status')).toContainText('could not push'); await expect(keyRow(page, 'NEWK')).toBeVisible(); }],
  ['refused 400', [400, { outcome: 'refused', reason: 'whole-file check failed' }],
    async (page) => { await expect(page.locator('.pt-status')).toHaveText('whole-file check failed'); }],
  ['refused 409', [409, { outcome: 'refused', reason: 'changed since you opened it' }],
    async (page, calls) => { await expect(page.locator('.pt-status')).toContainText('changed since you opened it'); await expect.poll(() => calls.read.length).toBe(2); }],
  ['504', [504, { error: 'hub timeout' }],
    async (page, calls) => { await expect(page.locator('.pt-status')).toHaveText('Save may still be finishing; reload in a minute and check Waiting to merge before saving again.'); expect(calls.save).toHaveLength(1); }],
  ['no outcome', [200, { hello: 1 }],
    async (page) => { await expect(page.locator('.pt-status')).toContainText('Save may still be finishing'); }],
  ['dropped connection', [200, null],
    async (page) => { await expect(page.locator('.pt-status')).toContainText('Save may still be finishing'); }],
]) {
  test(`reply: ${label}`, async ({ page }) => {
    const calls = await open(page, { replies: [reply] });
    await tool(page, 'db').getByRole('button', { name: 'Remove db' }).click();
    await page.getByRole('button', { name: 'Yes, remove db' }).click();
    await page.locator('#pt-save').click();
    await check(page, calls);
    await page.waitForTimeout(150);
    expect(calls.save).toHaveLength(1);   // never retried
  });
}

test('keys-only mode shows the notice and only the keys list', async ({ page }) => {
  await open(page, { read: readBody({
    mode: 'keys-only', notice: "Wheelchair and custom tools (saved in .mcp.json) can't be shown or edited here: pull requests need a single matching GitHub fetch and push destination",
    token: { project: '/p', baseline: null, key_revision: 4 }, source: null, checks: {}, references: {}, keys: ['A_KEY'],
  }) });
  await expect(page.getByText("Wheelchair and custom tools (saved in .mcp.json) can't be shown or edited here", { exact: false })).toBeVisible();
  await expect(page.locator('.pt-tool')).toHaveCount(0);
  await expect(page.locator('#pt-add')).toHaveCount(0);
  await expect(keyRow(page, 'A_KEY')).toContainText('unknown');
});

test('unreadable source shows the reason and Start over sends start_over', async ({ page }) => {
  const calls = await open(page, { read: readBody({
    source: { state: 'unreadable', reason: 'not a regular file; edit it by hand or Start over', document: null },
    keys: ['K'], references: {},
  }), replies: [[200, { outcome: 'opened', key_revision: 1, keys: ['K'], pr_url: 'https://github.com/o/n/pull/1', warnings: [] }]] });
  await expect(page.getByText('not a regular file; edit it by hand or Start over')).toBeVisible();
  await expect(page.locator('#pt-add')).toHaveCount(0);
  await expect(keyRow(page, 'K')).toBeVisible();
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.locator('.pt-status a')).toBeVisible();
  expect(calls.save[0]).toMatchObject({ tools: {}, start_over: true });
});

test.describe('phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('no sideways scroll and the main flow works', { tag: '@firefox' }, async ({ page }) => {
    const calls = await open(page, { read: readBody({
      checks: { db: { skip: ['A very long reason that has to wrap on a narrow screen, for sure and certainly'], key_warnings: ['needs DB_TOKEN_WITH_A_VERY_LONG_NAME_INDEED, not set on this machine'] } },
      waiting: [{ number: 12, url: 'https://github.com/o/n/pull/12', title: 'A long pull request title that goes on and on', branch: 'wc-tools/abc' }],
    }) });
    await noSideScroll(page);
    await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
    await page.getByRole('button', { name: 'Add a header' }).click();
    await page.getByLabel('Header kind').last().selectOption('key');
    await noSideScroll(page);
    await page.getByLabel('URL', { exact: true }).fill('https://narrow.example/mcp/with/a/really/long/path/that/keeps/going/and/going/and/going');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
    await page.getByLabel('URL', { exact: true }).fill('https://narrow.example/mcp/with/a/really/long/path/that/keeps/going/and/going/and/going');
    await page.getByRole('button', { name: 'Keep changes' }).click();
    await noSideScroll(page);
    await page.locator('#pt-save').click();
    await expect(page.locator('.pt-status')).toHaveText('Saved');
    await page.getByLabel('Value for DB_TOKEN').fill('s3cret');
    await page.getByRole('button', { name: 'Set DB_TOKEN' }).click();
    await expect.poll(() => calls.save.length).toBe(2);
    await noSideScroll(page);
    await expect.poll(() => page.locator('#pt-save').evaluate((el) => { const r = el.getBoundingClientRect(); return r.x + r.width; })).toBeLessThanOrEqual(390);
  });
});

test("a reserved name referenced in a setting is read as the agent's own environment, not a key", async ({ page }) => {
  const calls = await open(page, { read: readBody({
    source: { state: 'ok', reason: null, document: { mcpServers: { app: { command: 'node', env: { PATH: '${PATH}', API_KEY: '${API_KEY}' } } } } },
    checks: {}, references: { API_KEY: ['app'] }, keys: ['API_KEY'],
  }) });
  await expect(tool(page, 'app').locator('li.pt-ro')).toContainText("(from the agent's own environment)");
  await expect(tool(page, 'app').locator('li.pt-ro .pt-chip')).toHaveCount(0);
  await expect(tool(page, 'app').locator('.pt-chip.set')).toHaveCount(1);   // API_KEY only
  await tool(page, 'app').getByRole('button', { name: 'Edit app' }).click();
  await page.getByLabel('Command', { exact: true }).fill('node2');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.getByRole('alert').filter({ hasText: "can't be set here" })).toHaveCount(0);
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save).toHaveLength(1);
  expect(calls.save[0].tools.app).toEqual({ command: 'node2', env: { PATH: '${PATH}', API_KEY: '${API_KEY}' } });
});

test('an unsaved tool removal survives a Settings re-render', async ({ page }) => {
  const calls = await open(page);
  await tool(page, 'web').getByRole('button', { name: 'Remove web' }).click();
  await page.getByRole('button', { name: 'Yes, remove web' }).click();
  await expect(tool(page, 'web')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new HashChangeEvent('hashchange')));
  await expect(tool(page, 'web')).toHaveCount(0);
  await expect(tool(page, 'db')).toBeVisible();
  await expect(page.locator('#pt-save')).toBeEnabled();
  expect(calls.read).toHaveLength(1);
});

const dbWith = (extra) => readBody({ source: { state: 'ok', reason: null, document: { mcpServers: { db: { command: 'npx', ...extra } } } }, keys: [], references: {}, checks: {} });
const KIND_MSG = "Can't change the kind: this tool has parts the form can't edit. Edit in the file.";

for (const [label, extra] of [
  ['a read-only setting', { env: { PATH: '${PATH}' } }],
  ['an argument with a newline', { args: ['a\nb'] }],
  ['an unknown field', { timeout: 5 }],
  ['a command with a variable', { command: '${BIN}' }],
]) {
  test(`changing kind is refused for ${label}`, async ({ page }) => {
    await open(page, { read: dbWith(extra) });
    await tool(page, 'db').getByRole('button', { name: 'Edit db' }).click();
    await page.getByLabel('Kind', { exact: true }).selectOption('http');
    await expect(page.getByRole('alert').filter({ hasText: KIND_MSG })).toBeVisible();
    await expect(page.getByLabel('Kind', { exact: true })).toHaveValue('command');
  });
}

test('the pickers are locked while a save is pending, and the reply lands on its own project', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = await open(page, { gate, replies: [[200, { outcome: 'saved', key_revision: 99, keys: ['ALPHA_K'], warnings: [] }]] });
  await page.getByLabel('Value for API_KEY').fill('v');
  await page.getByRole('button', { name: 'Set API_KEY' }).click();
  await expect.poll(() => calls.save.length).toBe(1);
  await expect(page.locator('#side-projects button').first()).toBeDisabled();
  await expect(page.locator('#project-picker')).toBeDisabled();
  release();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  await expect(keyRow(page, 'ALPHA_K')).toBeVisible();
  await expect(page.locator('#side-projects button').first()).toBeEnabled();
});

test('arguments with a variable are read-only and kept as sent', async ({ page }) => {
  const calls = await open(page, { read: dbWith({ args: ['--db', '${DB_URL}'] }) });
  await tool(page, 'db').getByRole('button', { name: 'Edit db' }).click();
  await expect(page.getByLabel('Arguments, one per line')).toHaveCount(0);
  await expect(page.getByText('edit in the file (kept as is)')).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('db2');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save[0].tools.db2.args).toEqual(['--db', '${DB_URL}']);
});

test('an unknown field is shown on the card and in the form', async ({ page }) => {
  await open(page, { read: dbWith({ timeout: 5 }) });
  await expect(tool(page, 'db')).toContainText('timeout: 5');
  await expect(tool(page, 'db')).toContainText('edit in the file');
  await tool(page, 'db').getByRole('button', { name: 'Edit db' }).click();
  await expect(page.locator('.pt-form')).toContainText('timeout: 5');
  await expect(page.locator('.pt-form')).toContainText('edit in the file');
});

test('key warnings follow the current key status', async ({ page }) => {
  await open(page, { replies: [[200, { outcome: 'saved', key_revision: 2, keys: ['API_KEY', 'DB_TOKEN'], warnings: [] }]],
    read: readBody({ checks: { db: { keys: ['DB_TOKEN'], key_warnings: ['needs DB_TOKEN, not set on this machine', 'other warning'] } } }) });
  await expect(tool(page, 'db')).toContainText('needs DB_TOKEN, not set on this machine');
  await page.getByLabel('Value for DB_TOKEN').fill('s');
  await page.getByRole('button', { name: 'Set DB_TOKEN' }).click();
  await expect(tool(page, 'db').locator('.pt-chip.set')).toHaveText('set');
  await expect(tool(page, 'db')).not.toContainText('not set on this machine');
  await expect(tool(page, 'db')).toContainText('other warning');
});

test('shared with comes from the loaded checks, on cards and while typing in the editor', async ({ page }) => {
  const mcpServers = { one: { command: 'node', env: { SHARED_K: '${SHARED_K}' } }, two: { command: 'node', env: { ALIAS: '${SHARED_K}' } } };
  await open(page, { read: readBody({
    source: { state: 'ok', reason: null, document: { mcpServers } }, references: { SHARED_K: ['one', 'two'] }, keys: ['SHARED_K'],
    checks: { one: { keys: ['SHARED_K'] }, two: { keys: ['SHARED_K'] } },
  }) });
  await expect(tool(page, 'one')).toContainText('shared with two (SHARED_K)');
  await expect(tool(page, 'two')).toContainText('shared with one (SHARED_K)');
  await tool(page, 'one').getByRole('button', { name: 'Edit one' }).click();
  await page.getByLabel('Setting kind').selectOption('key');
  await expect(page.locator('.pt-shared')).toContainText('shared with two');
  await page.getByLabel('Setting name').fill('OTHER');
  await expect(page.locator('.pt-shared')).toBeHidden();
  await page.getByLabel('Setting name').fill('SHARED_K');
  await expect(page.locator('.pt-shared')).toContainText('shared with two');
});

test('an unreadable source still shows waiting pull requests', async ({ page }) => {
  await open(page, { read: readBody({
    source: { state: 'unreadable', reason: 'broken', document: null }, keys: [], references: {},
    waiting: [{ number: 5, url: 'https://github.com/o/n/pull/5', title: 'Old change', branch: 'b' }],
  }) });
  await expect(page.locator('.pt-waiting a')).toHaveAttribute('href', 'https://github.com/o/n/pull/5');
  await expect(page.getByRole('button', { name: 'Start over' })).toBeVisible();
});

async function openBare(page, opts) {
  const calls = await stub(page, opts);
  await openPage(page, context, '/app/projects?machine=hub&project=%2Ftmp%2Fproj-alpha&tab=settings');
  return calls;
}
const betaRead = () => readBody({ keys: ['BETA_K'], references: {}, token: { project: '/b', baseline: null, key_revision: 7 }, mode: 'keys-only', source: null });

test('machine key warnings show for read-only tools and rows, and follow the key status', async ({ page }) => {
  const tools = {
    ro: { command: 'run', env: { K1: '${K1}' }, headers: { a: 'b' } },
    multi: { type: 'http', url: 'https://m.example/mcp', headers: { 'X-M': 'a ${A} b ${B}' } },
    al: { command: 'node', env: { ALIAS: '${TOKEN}' } },
  };
  await open(page, {
    replies: [[200, { outcome: 'saved', key_revision: 2, keys: ['K1'], warnings: [] }]],
    read: readBody({
      source: { state: 'ok', reason: null, document: { mcpServers: tools } }, keys: [], references: { K1: ['ro'] },
      checks: {
        ro: { keys: ['K1'], key_warnings: ['needs K1, not set on this machine'] },
        multi: { keys: ['A', 'B'], key_warnings: ['needs A, not set on this machine', 'needs B, not set on this machine'] },
        al: { keys: ['TOKEN'], key_warnings: ['needs TOKEN, not set on this machine'] },
      },
    }),
  });
  await expect(tool(page, 'ro')).toContainText('needs K1, not set on this machine');
  await expect(tool(page, 'multi')).toContainText('needs A, not set on this machine');
  await expect(tool(page, 'multi')).toContainText('needs B, not set on this machine');
  await expect(tool(page, 'al')).toContainText('needs TOKEN, not set on this machine');
  await page.getByLabel('Value for K1').fill('s');
  await page.getByRole('button', { name: 'Set K1' }).click();
  await expect(keyRow(page, 'K1').locator('.pt-chip.set')).toBeVisible();
  await expect(tool(page, 'ro')).not.toContainText('needs K1');
  await expect(tool(page, 'multi')).toContainText('needs A, not set on this machine');
  await expect(tool(page, 'al')).toContainText('needs TOKEN, not set on this machine');
});

test('the pickers are locked during the reload after opened', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = await open(page, {
    replies: [[200, { outcome: 'opened', key_revision: 1, keys: ['API_KEY'], pr_url: 'https://github.com/o/n/pull/77', warnings: [] }]],
    read: async (n) => { if (n === 2) { await gate; } return readBody(); },
  });
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://y.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.read.length).toBe(2);
  await expect(page.locator('#side-projects button').first()).toBeDisabled();
  release();
  await expect(page.locator('.pt-status a')).toHaveAttribute('href', 'https://github.com/o/n/pull/77');
});

test('the pickers are locked while a remove-key reply is pending', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const calls = await open(page, { gate, replies: [[200, { outcome: 'removed', key_revision: 5, keys: [] }]] });
  await keyRow(page, 'API_KEY').getByRole('button', { name: 'Remove API_KEY' }).click();
  await page.getByRole('button', { name: 'Yes, remove API_KEY' }).click();
  await expect.poll(() => calls.remove.length).toBe(1);
  await expect(page.locator('#side-projects button').first()).toBeDisabled();
  release();
  await expect(page.locator('.pt-status')).toHaveText('Key removed');
  await expect(page.locator('#side-projects button').first()).toBeEnabled();
});

test('a __proto__ header survives an edit of its tool URL', async ({ page }) => {
  const mcpServers = JSON.parse('{"web":{"type":"http","url":"https://x.example/mcp","headers":{"__proto__":"v","a":"b"}}}');
  const calls = await open(page, { read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: {} }) });
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://y.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  const headers = calls.save[0].tools.web.headers;
  expect(Object.hasOwn(headers, '__proto__')).toBe(true);
  expect(headers.a).toBe('b');
  expect(Object.getOwnPropertyDescriptor(headers, '__proto__').value).toBe('v');
  expect(calls.save[0].tools.web.url).toBe('https://y.example/mcp');
});

test('a tool and a key named constructor render and save', async ({ page }) => {
  const mcpServers = JSON.parse('{"constructor":{"command":"x","env":{"constructor":"${constructor}"}}}');
  const calls = await open(page, {
    read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: { constructor: ['constructor'] }, checks: { constructor: { keys: ['constructor'] } } }),
    replies: [[200, { outcome: 'saved', key_revision: 2, keys: ['constructor'], warnings: [] }], [200, { outcome: 'saved', key_revision: 3, keys: ['constructor'], warnings: [] }]],
  });
  await expect(tool(page, 'constructor')).toContainText('needs constructor, not set on this machine');
  await expect(keyRow(page, 'constructor')).toContainText('used by constructor');
  await page.getByLabel('Value for constructor').fill('s');
  await page.getByRole('button', { name: 'Set constructor' }).click();
  await expect(keyRow(page, 'constructor').locator('.pt-chip.set')).toBeVisible();
  expect(Object.keys(calls.save[0].keys)).toEqual(['constructor']);
  await tool(page, 'constructor').getByRole('button', { name: 'Edit constructor' }).click();
  await page.getByLabel('Command', { exact: true }).fill('y');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save[1].tools.constructor.command).toBe('y');
  expect(calls.save[1].tools.constructor.env.constructor).toBe('${constructor}');
});

test('a $ in the text before a key is refused', async ({ page }) => {
  const calls = await open(page, {});
  await page.locator('#pt-add').click();
  await page.getByLabel('Name', { exact: true }).fill('hh');
  await page.getByLabel('Kind', { exact: true }).selectOption('http');
  await page.getByLabel('URL', { exact: true }).fill('https://h.example/mcp');
  await page.getByRole('button', { name: 'Add a header' }).click();
  await page.getByLabel('Header name').fill('Authorization');
  await page.getByLabel('Header kind').selectOption('key');
  await page.getByLabel('Text before the key').fill('Bearer $');
  await page.getByLabel('Key name', { exact: true }).fill('NEW_K');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.getByRole('alert').filter({ hasText: "The text before the key can't contain $." })).toBeVisible();
  expect(calls.save).toHaveLength(0);
});

const NEEDS_TOKEN = 'needs TOKEN, not set on this machine';

test('key warnings and shared with follow the loaded checks, not draft edits', async ({ page }) => {
  const mcpServers = { a: { command: 'x', env: { TOKEN: '${TOKEN}' } }, b: { command: 'y', env: { ALIAS: '${TOKEN}' } } };
  await open(page, {
    replies: [[200, { outcome: 'removed', key_revision: 2, keys: [] }], [200, { outcome: 'saved', key_revision: 3, keys: ['TOKEN'], warnings: [] }]],
    read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: ['TOKEN'], references: { TOKEN: ['a', 'b'] },
      checks: { a: { keys: ['TOKEN'], held_back: [], skip: [], key_warnings: [] }, b: { keys: ['TOKEN'], held_back: [], skip: [], key_warnings: [] } } }),
  });
  for (const n of ['a', 'b']) await expect(tool(page, n)).not.toContainText('needs');
  await expect(tool(page, 'a')).toContainText('shared with b (TOKEN)');
  await expect(tool(page, 'b')).toContainText('shared with a (TOKEN)');
  await keyRow(page, 'TOKEN').getByRole('button', { name: 'Remove TOKEN' }).click();
  await page.getByRole('button', { name: 'Yes, remove TOKEN' }).click();
  for (const n of ['a', 'b']) await expect(tool(page, n)).toContainText(NEEDS_TOKEN);
  // an unsaved edit that drops a's TOKEN setting changes nothing
  await tool(page, 'a').getByRole('button', { name: 'Edit a' }).click();
  await page.getByRole('button', { name: 'Remove setting' }).click();
  await page.getByRole('button', { name: 'Keep changes' }).click();
  for (const n of ['a', 'b']) await expect(tool(page, n)).toContainText(NEEDS_TOKEN);
  await expect(tool(page, 'a')).toContainText('shared with b (TOKEN)');
  await page.getByLabel('Value for TOKEN').fill('s');
  await page.getByRole('button', { name: 'Set TOKEN' }).click();
  for (const n of ['a', 'b']) await expect(tool(page, n)).not.toContainText('needs');
  await expect(tool(page, 'b')).toContainText('shared with a (TOKEN)');
});

test('renaming an editable header to a read-only header name is refused', async ({ page }) => {
  const mcpServers = { web: { type: 'http', url: 'https://x.example/mcp', headers: { A: 'plain', Z: 'a ${P} b ${Q}' } } };
  const calls = await open(page, { read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: {}, checks: {} }) });
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('Header name').fill('Z');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Z is listed twice.' })).toBeVisible();
  await page.getByLabel('Header name').fill('A');
  await page.getByLabel('URL', { exact: true }).fill('https://y.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save[0].tools.web.headers).toEqual({ A: 'plain', Z: 'a ${P} b ${Q}' });
});

test('arguments with a carriage return are read-only and kept on a rename', async ({ page }) => {
  const args = ['left\rright', 'last\r'];
  const calls = await open(page, { read: dbWith({ args }) });
  await tool(page, 'db').getByRole('button', { name: 'Edit db' }).click();
  await expect(page.getByLabel('Arguments, one per line')).toHaveCount(0);
  await page.getByLabel('Name', { exact: true }).fill('db2');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toHaveText('Saved');
  expect(calls.save[0].tools.db2.args).toEqual(args);
});

test('cards use the baseline name across a rename and a removal', async ({ page }) => {
  const mcpServers = { db: { command: 'node', env: { DB_TOKEN: '${DB_TOKEN}' } }, other: { command: 'node', env: { X: '${DB_TOKEN}' } } };
  await open(page, { read: readBody({
    source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: {},
    checks: { db: { skip: ['Codex: skipped db'], keys: ['DB_TOKEN'] }, other: { keys: ['DB_TOKEN'] } },
  }) });
  await tool(page, 'db').getByRole('button', { name: 'Edit db' }).click();
  await page.getByLabel('Name', { exact: true }).fill('db2');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(tool(page, 'db2')).toContainText('Codex: skipped db');
  await expect(tool(page, 'db2')).toContainText('needs DB_TOKEN, not set on this machine');
  await expect(tool(page, 'db2')).toContainText('shared with other (DB_TOKEN)');
  await expect(tool(page, 'other')).toContainText('shared with db2 (DB_TOKEN)');
  await tool(page, 'db2').getByRole('button', { name: 'Remove db2' }).click();
  await page.getByRole('button', { name: 'Yes, remove db2' }).click();
  await expect(tool(page, 'other')).not.toContainText('shared with');
});

test('fields the user did not change are sent exactly as read', async ({ page }) => {
  const mcpServers = {
    w: { type: 'http', url: 'https://a', headers: {} },
    c: { command: 'old' },
    d: { command: 'old', args: ['x', 'y'] },
  };
  const calls = await open(page, { read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: {}, checks: {} }) });
  await tool(page, 'w').getByRole('button', { name: 'Edit w' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://b');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await tool(page, 'c').getByRole('button', { name: 'Edit c' }).click();
  await page.getByLabel('Command', { exact: true }).fill('new');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await tool(page, 'd').getByRole('button', { name: 'Edit d' }).click();
  await page.getByLabel('Command', { exact: true }).fill('new');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  const sent = calls.save[0].tools;
  expect(sent.w).toEqual({ type: 'http', url: 'https://b', headers: {} });
  expect(sent.c).toEqual({ command: 'new' });
  expect(Object.keys(sent.c)).toEqual(['command']);
  expect(sent.d).toEqual({ command: 'new', args: ['x', 'y'] });
});

test('a failed reload after a 409 is shown with a Reload button', async ({ page }) => {
  const calls = await open(page, {
    read: (n) => (n === 1 ? readBody() : [504, { error: 'hub timeout' }]),
    replies: [[409, { outcome: 'refused', reason: 'changed since you opened it' }]],
  });
  await tool(page, 'db').getByRole('button', { name: 'Remove db' }).click();
  await page.getByRole('button', { name: 'Yes, remove db' }).click();
  await page.locator('#pt-save').click();
  const st = page.locator('.pt-status');
  await expect(st).toContainText('changed since you opened it');
  await expect(st).toContainText("Couldn't reload the project: hub timeout");
  await expect(st.getByRole('button', { name: 'Reload' })).toBeVisible();
  await expect(st).not.toContainText('reloaded');
  expect(calls.read).toHaveLength(2);
});

test('a failed reload after opened shows the pull request link and the reload error', async ({ page }) => {
  await open(page, {
    read: (n) => (n === 1 ? readBody() : [504, { error: 'hub timeout' }]),
    replies: [[200, { outcome: 'opened', key_revision: 1, keys: ['API_KEY'], pr_url: 'https://github.com/o/n/pull/7', warnings: [] }]],
  });
  await tool(page, 'db').getByRole('button', { name: 'Remove db' }).click();
  await page.getByRole('button', { name: 'Yes, remove db' }).click();
  await page.locator('#pt-save').click();
  const st = page.locator('.pt-status');
  await expect(st.locator('a')).toHaveAttribute('href', 'https://github.com/o/n/pull/7');
  await expect(st).toContainText("Couldn't reload the project: hub timeout");
  await expect(st.getByRole('button', { name: 'Reload' })).toBeVisible();
});

test('editing one field sends the raw entry with only that field changed', async ({ page }) => {
  const mcpServers = {
    w: { type: 'http', url: 'https://a', headers: { ' X-Legacy ': 'a', Authorization: 'Bearer ${TOK}', Weird: 5 }, timeout: 5 },
    c: { command: 'old', args: ['x', 'y'], env: { ' E ': 'v', K: '${K}', N: 3 }, retries: 2 },
  };
  const calls = await open(page, { read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: {}, checks: {} }) });
  await tool(page, 'w').getByRole('button', { name: 'Edit w' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://b');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await tool(page, 'c').getByRole('button', { name: 'Edit c' }).click();
  await page.getByLabel('Command', { exact: true }).fill('new');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  const sent = calls.save[0].tools;
  expect(sent.w).toEqual({ ...mcpServers.w, url: 'https://b' });
  expect(Object.keys(sent.w.headers)).toEqual([' X-Legacy ', 'Authorization', 'Weird']);
  expect(sent.c).toEqual({ ...mcpServers.c, command: 'new' });
});

test('an edited header name with a space at the end is refused', async ({ page }) => {
  await open(page, { read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers: { w: { type: 'http', url: 'https://a', headers: { 'X-A': '1' } } } } }, keys: [], references: {}, checks: {} }) });
  await tool(page, 'w').getByRole('button', { name: 'Edit w' }).click();
  await page.getByLabel('Header name').fill('X-A ');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'has a space at the start or end' })).toBeVisible();
});

test('the open editor shows the value field when a key is removed from the Keys list', async ({ page }) => {
  await open(page, { replies: [[200, { outcome: 'removed', key_revision: 2, keys: [] }]] });
  await page.locator('#pt-add').click();
  await page.getByRole('button', { name: 'Add a setting' }).click();
  await page.getByLabel('Setting name').fill('API_KEY');
  await page.getByLabel('Setting kind').selectOption('key');
  await expect(page.getByLabel('Value for the new key')).toBeHidden();
  await keyRow(page, 'API_KEY').getByRole('button', { name: 'Remove API_KEY' }).click();
  await page.getByRole('button', { name: 'Yes, remove API_KEY' }).click();
  await expect(keyRow(page, 'API_KEY').locator('.pt-chip')).toHaveText('not set');
  await expect(page.getByLabel('Value for the new key')).toBeVisible();
});

test('the Reload button is disabled while its own read is pending', async ({ page }) => {
  let release;
  const gate = new Promise((r) => { release = r; });
  await open(page, {
    read: async (n) => { if (n === 3) await gate; return n === 2 ? [504, { error: 'hub timeout' }] : readBody(); },
    replies: [[409, { outcome: 'refused', reason: 'changed since you opened it' }]],
  });
  await tool(page, 'db').getByRole('button', { name: 'Remove db' }).click();
  await page.getByRole('button', { name: 'Yes, remove db' }).click();
  await page.locator('#pt-save').click();
  const reload = page.locator('.pt-status').getByRole('button', { name: 'Reload' });
  await expect(reload).toBeEnabled();
  await reload.click();
  await expect(reload).toBeDisabled();
  release();
  await expect(page.locator('.pt-status')).toContainText('The project was reloaded');
});

test('editing one header value keeps an untouched sibling header name exactly', async ({ page }) => {
  const mcpServers = { w: { type: 'http', url: 'https://a', headers: { ' X-Legacy ': 'a', Other: 'b' }, timeout: 5 } };
  const calls = await open(page, { read: readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: {}, checks: {} }) });
  await tool(page, 'w').getByRole('button', { name: 'Edit w' }).click();
  await page.getByLabel('Header value').nth(1).fill('c');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  const sent = calls.save[0].tools.w;
  expect(sent).toEqual({ type: 'http', url: 'https://a', headers: { ' X-Legacy ': 'a', Other: 'c' }, timeout: 5 });
  expect(Object.keys(sent.headers)).toEqual([' X-Legacy ', 'Other']);
});

const withTools = (mcpServers) => readBody({ source: { state: 'ok', reason: null, document: { mcpServers } }, keys: [], references: {}, checks: {} });

test('R6-1: an untouched tool name is kept exactly; an edited name with a space is refused', async ({ page }) => {
  const raw = { command: 'npx', args: ['-y', 'x'], env: {}, timeout: 5 };
  const calls = await open(page, { read: withTools({ ' legacy ': structuredClone(raw) }) });
  await page.getByRole('button', { name: 'Edit  legacy ' }).click();
  await page.getByLabel('Command', { exact: true }).fill('node');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].tools).toEqual({ ' legacy ': { ...raw, command: 'node' } });
  expect(Object.keys(calls.save[0].tools)).toEqual([' legacy ']);
  await page.getByRole('button', { name: 'Edit  legacy ' }).click();
  await page.getByLabel('Name', { exact: true }).fill('x ');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.locator('.inline-err').first()).toContainText('space at the start or end');
});

test('R6-1: "Add a key" with a trailing space is refused, not trimmed', async ({ page }) => {
  const calls = await open(page);
  await page.getByLabel('New key name').fill('K ');
  await page.getByLabel('New key value').fill('v');
  await page.getByRole('button', { name: 'Add a key' }).click();
  await expect(page.locator('.pt-addkey + .inline-err')).toContainText('space at the start or end');
  expect(calls.save).toHaveLength(0);
});

test('R6-1: removing a tool closes its open editor and the tool does not come back', async ({ page }) => {
  const calls = await open(page, { read: withTools({ a: { command: 'x' }, b: { command: 'y' } }) });
  await page.getByRole('button', { name: 'Edit a' }).click();
  await page.getByRole('button', { name: 'Remove a' }).click();
  await page.getByRole('button', { name: 'Yes, remove a' }).click();
  await expect(page.locator('form.pt-form')).toHaveCount(0);
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].tools).toEqual({ b: { command: 'y' } });
  // a rename in progress
  await page.getByRole('button', { name: 'Edit b' }).click();
  await page.getByLabel('Name', { exact: true }).fill('c');
  await page.getByRole('button', { name: 'Remove b' }).click();
  await page.getByRole('button', { name: 'Yes, remove b' }).click();
  await expect(page.locator('form.pt-form')).toHaveCount(0);
  await expect(page.locator('.pt-tool')).toHaveCount(0);
});

test('R6-1: a tool the form cannot edit still shows its kind and what it runs', async ({ page }) => {
  await open(page, { read: withTools({ w: { type: 'http', url: 'https://x', env: {} } }) });
  await expect(tool(page, 'w').locator('.pt-chip:not(.source)')).toHaveText('web address');
  await expect(tool(page, 'w')).toContainText('https://x');
  await expect(tool(page, 'w')).toContainText('Edit in the file');
});

test('R6-2: a touched field that ends equal to the original is written back as read', async ({ page }) => {
  const calls = await open(page, { read: withTools({ c: { command: 'run', env: {}, args: [] } }) });
  await page.getByRole('button', { name: 'Edit c' }).click();
  await page.getByRole('button', { name: 'Add a setting' }).click();
  await page.getByRole('button', { name: /Remove setting/ }).first().click();
  await page.getByLabel('Arguments, one per line').fill('x');
  await page.getByLabel('Arguments, one per line').fill('');
  await page.getByLabel('Command', { exact: true }).fill('run2');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].tools.c).toEqual({ command: 'run2', env: {}, args: [] });
});

test('R6-2: command and web address are not trimmed', async ({ page }) => {
  const calls = await open(page, { read: withTools({ w: { type: 'http', url: 'https://a', headers: {} } }) });
  await page.getByRole('button', { name: 'Edit w' }).click();
  await page.getByLabel('URL', { exact: true }).fill(' https://b ');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].tools.w).toEqual({ type: 'http', url: ' https://b ', headers: {} });
});

test('R6-2: typing in the web address and restoring it sends the entry unchanged', async ({ page }) => {
  const raw = { type: 'http', url: 'https://a', headers: {}, timeout: 3 };
  await open(page, { read: withTools({ w: structuredClone(raw) }) });
  await page.getByRole('button', { name: 'Edit w' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://zz');
  await page.getByLabel('URL', { exact: true }).fill('https://a');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.locator('#pt-save')).toBeDisabled();
});

test('R7-1: a setting with a newline is read-only, refuses a kind change and is sent unchanged', async ({ page }) => {
  const calls = await open(page, { read: withTools({ n: { command: 'a', env: { NOTE: 'first\nsecond' } } }) });
  await page.getByRole('button', { name: 'Edit n' }).click();
  await expect(page.locator('.pt-row.ro')).toHaveCount(1);
  await page.getByLabel('Kind', { exact: true }).selectOption('http');
  await expect(page.getByRole('alert').filter({ hasText: KIND_MSG })).toBeVisible();
  await page.getByLabel('Command', { exact: true }).fill('b');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].tools.n).toEqual({ command: 'b', env: { NOTE: 'first\nsecond' } });
});

test('R7-1: a header value with a tab is read-only', async ({ page }) => {
  await open(page, { read: withTools({ w: { type: 'http', url: 'https://x', headers: { A: 'a\tb' } } }) });
  await page.getByRole('button', { name: 'Edit w' }).click();
  await expect(page.locator('.pt-row.ro')).toHaveCount(1);
});

test('R7-1: a command with a control character is read-only and kept on an unrelated edit', async ({ page }) => {
  const calls = await open(page, { read: withTools({ c: { command: 'run\u0007', args: ['a'] } }) });
  await page.getByRole('button', { name: 'Edit c' }).click();
  await expect(page.getByLabel('Command', { exact: true })).toHaveCount(0);
  await page.getByLabel('Arguments, one per line').fill('b');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].tools.c).toEqual({ command: 'run\u0007', args: ['b'] });
});

test('R7-1: a tool name with a newline shows read-only with no Edit button', async ({ page }) => {
  await open(page, { read: withTools({ 'a\nb': { command: 'x' } }) });
  await expect(page.locator('.pt-tool')).toHaveCount(1);
  await expect(page.locator('.pt-tool')).toContainText('Edit in the file');
  await expect(page.getByRole('button', { name: /^Edit / })).toHaveCount(0);
});

test('R7-1: a read-only web tool card shows every raw field and its key chip', async ({ page }) => {
  await open(page, { read: { ...withTools({ w: { type: 'http', url: 'https://x', env: {}, headers: { A: 'plain', B: 'Bearer ${TOK}' }, timeout: 5 } }), checks: { w: { keys: ['TOK'] } } } });
  const card = tool(page, 'w');
  await expect(card).toContainText('headers: {"A":"plain","B":"Bearer ${TOK}"}');
  await expect(card.locator('.pt-chip.unset')).toHaveText('not set');
  await expect(card).toContainText('timeout: 5');
});

test('R7-2: a read-only value with a newline shows in its JSON form, not collapsed', async ({ page }) => {
  await open(page, { read: withTools({ n: { command: 'a', env: { NOTE: 'first\nsecond' } } }) });
  await expect(tool(page, 'n')).toContainText('"first\\nsecond"');
});

test('R8-2: a tool with both url and command shows every raw field in file order', async ({ page }) => {
  await open(page, { read: withTools({ w: { type: 'http', url: 'https://x', command: 'run-me', headers: { A: 'b' } } }) });
  const card = tool(page, 'w');
  await expect(card.locator('.pt-chip:not(.source)').first()).toHaveText('web address');
  const lines = await card.locator('.pt-field').allTextContents();
  expect(lines).toEqual(['type: http', 'url: https://x', 'command: run-me', 'headers: {"A":"b"}']);
  await expect(card.getByRole('button', { name: /^Edit / })).toHaveCount(0);
});

test('R8-2: an unknown type is shown as written with all its fields', async ({ page }) => {
  await open(page, { read: withTools({ c: { type: 'custom', timeout: 5000 } }) });
  const card = tool(page, 'c');
  await expect(card.locator('.pt-chip:not(.source)').first()).toHaveText('custom');
  await expect(card).toContainText('type: custom');
  await expect(card).toContainText('timeout: 5000');
});

test('R8-2: an editable header row with a key and trailing text shows the key status', async ({ page }) => {
  const mk = (keys) => ({ ...withTools({ h: { type: 'http', url: 'https://x', headers: { Authorization: 'Bearer ${TOKEN} trailing' } } }), keys, checks: { h: { keys: ['TOKEN'] } } });
  await open(page, { read: mk(['TOKEN']) });
  await expect(tool(page, 'h').locator('.pt-ro')).toContainText('‹key TOKEN›');
  await expect(tool(page, 'h').locator('.pt-ro .pt-chip')).toHaveText('set');
  await page.unroute('**/wheelchair/api/project-tools/*');
  const page2 = await page.context().newPage();
  await open(page2, { read: mk([]) });
  await expect(tool(page2, 'h').locator('.pt-ro')).toContainText('‹key TOKEN›');
  await expect(tool(page2, 'h').locator('.pt-ro .pt-chip')).toHaveText('not set');
});

test('R8-2: a tool the form cannot edit shows a key line from the machine checks', async ({ page }) => {
  await open(page, { read: { ...withTools({ k: { command: 'a', env: 5 } }), keys: [], checks: { k: { keys: ['K'] } } } });
  const card = tool(page, 'k');
  await expect(card).toContainText('‹key K›');
  await expect(card.locator('.pt-chip.unset')).toHaveText('not set');
});

test('R8-2: a field value with HTML is shown as text and creates no element', async ({ page }) => {
  await open(page, { read: withTools({ x: { type: 'custom', note: '<b>x</b>' } }) });
  const card = tool(page, 'x');
  await expect(card).toContainText('note: <b>x</b>');
  await expect(card.locator('b')).toHaveCount(0);
});

test('catalog prepares a preset and polls to ready', async ({ page }) => {
  const calls = await open(page, { unity: [{ command: 'uvx', fetch: { state: 'running' } }, { fetch: { state: 'running' } }, { fetch: { state: 'ready' } }] });
  await expect(page.getByRole('button', { name: 'Add MCP for Unity' })).toHaveCount(0);
  await expect(page.getByText('Install the package.')).not.toBeVisible();
  await expect(page.getByRole('link', { name: 'Setup instructions' })).not.toBeVisible();
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(tool(page, 'unity')).toContainText('Wheelchair');
  await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Added' })).toBeDisabled();
  await expect(page.locator('.pt-tools').getByText('Ready', { exact: true })).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.pt-catalog').getByText('Ready', { exact: true })).toBeVisible();
  expect(calls.unity.filter(c => c.poll)).toHaveLength(2);
});

// ---- Runs on Windows ------------------------------------------------------------------------
const LOCAL = () => ({ type: 'http', url: 'http://localhost:8080/mcp' });
const winRead = (over = {}, servers = {}) => readBody({
  wsl: true, windows: [],
  source: { state: 'ok', reason: null, document: { other: 1, mcpServers: { ...SERVERS(), loc: LOCAL(), ...servers } } },
  ...over,
});
const sw = (page, name) => tool(page, name).getByLabel('Runs on Windows');
const line = (page, name) => tool(page, name).locator('.pt-win-status');
const answer = (state, extra = {}) => (n, body) => ({ wsl: true, status: Object.fromEntries(body.tools.map((t) => [t.id, { state, ...extra }])) });

test('the Runs on Windows switch shows only on WSL for eligible web addresses and follows URL edits', async ({ page }) => {
  await open(page, { read: winRead() });
  await expect(sw(page, 'loc')).toBeVisible();
  await expect(sw(page, 'loc')).not.toBeChecked();
  await expect(tool(page, 'loc').getByText("Turn on if this tool's server runs on Windows. Agents here reach it through wheelchair.")).toBeVisible();
  await expect(sw(page, 'web')).toBeHidden();
  await expect(sw(page, 'db')).toBeHidden();
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  const form = page.locator('form.pt-form');
  await expect(form.getByLabel('Runs on Windows')).toBeVisible();
  await form.getByLabel('URL', { exact: true }).fill('https://x.example/mcp');
  await expect(form.getByLabel('Runs on Windows')).toBeHidden();
  await form.getByLabel('URL', { exact: true }).fill('http://127.0.0.1:99999/mcp');
  await expect(form.getByLabel('Runs on Windows')).toBeHidden();
  await form.getByLabel('URL', { exact: true }).fill('http://127.0.0.1:9000/mcp');
  await expect(form.getByLabel('Runs on Windows')).toBeVisible();
});

test('the switch is hidden when the machine is not WSL', async ({ page }) => {
  const calls = await open(page, { read: winRead({ wsl: false, windows: ['loc'] }) });
  await expect(sw(page, 'loc')).toBeHidden();
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  await expect(page.locator('form.pt-form').getByLabel('Runs on Windows')).toBeHidden();
  expect(calls.status).toHaveLength(0);
});

test('a switch change alone is dirty and saves windows with tools', async ({ page }) => {
  const calls = await open(page, { read: winRead() });
  await expect(page.locator('#pt-save')).toBeDisabled();
  await sw(page, 'loc').check();
  await expect(page.locator('#pt-save')).toBeEnabled();
  await sw(page, 'loc').uncheck();
  await expect(page.locator('#pt-save')).toBeDisabled();
  await sw(page, 'loc').check();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  expect(calls.save).toHaveLength(1);
  expect(calls.save[0].windows).toEqual(['loc']);
  expect(calls.save[0].tools.loc).toEqual(LOCAL());
});

for (const [initial, cardOn] of [[true, false], [false, true]]) {
  test(`open editor follows card switch ${initial ? 'off' : 'on'} through save`, async ({ page }) => {
    const calls = await open(page, { read: winRead({ windows: initial ? ['loc'] : [] }) });
    await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
    const form = page.locator('form.pt-form');
    await sw(page, 'loc').setChecked(cardOn);
    await form.getByLabel('URL', { exact: true }).fill('http://localhost:8080/updated');
    await form.getByRole('button', { name: 'Keep changes' }).click();
    await page.locator('#pt-save').click();
    await expect.poll(() => calls.save.length).toBe(1);
    expect(calls.save[0].windows).toEqual(cardOn ? ['loc'] : []);
  });
}

test('the form switch follows the card until touched, then the form choice wins', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc'] }) });
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  const form = page.locator('form.pt-form');
  const formSwitch = form.getByLabel('Runs on Windows');
  await sw(page, 'loc').uncheck();
  await expect(formSwitch).not.toBeChecked();
  await formSwitch.check();
  await form.getByLabel('URL', { exact: true }).fill('http://localhost:8080/updated');
  await form.getByRole('button', { name: 'Keep changes' }).click();
  await page.locator('#pt-save').click();
    await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].windows).toEqual(['loc']);
});

test('cancel discards the form switch choice but keeps the card switch change', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc'] }) });
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  const form = page.locator('form.pt-form');
  await sw(page, 'loc').uncheck();
  await form.getByRole('button', { name: 'Cancel' }).click();
  await expect(sw(page, 'loc')).not.toBeChecked();
  await page.locator('#pt-save').click();
    await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].windows).toEqual([]);
});

test('rename and delete update the saved windows list; marks on hidden entries are kept', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc', 'web', 'gone'] }) });
  await expect(sw(page, 'loc')).toBeChecked();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  await page.getByLabel('Name', { exact: true }).fill('renamed');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(sw(page, 'renamed')).toBeChecked();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  expect(calls.save[0].windows).toEqual(['web', 'renamed']);   // web is hidden and kept; gone no longer exists
});

test('a mark on a hidden entry stays; deleting an entry removes its mark', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc'] }, { loc2: { type: 'http', url: 'http://localhost:9/x' } }) });
  await sw(page, 'loc2').check();
  await tool(page, 'loc2').getByRole('button', { name: 'Edit loc2' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://elsewhere.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await tool(page, 'loc').getByRole('button', { name: 'Remove loc' }).click();
  await page.getByRole('button', { name: 'Yes, remove loc' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  expect(calls.save[0].windows).toEqual(['loc2']);
  expect(Object.keys(calls.save[0].tools)).not.toContain('loc');
});

test('a key-only save sends no windows', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), replies: [[200, { outcome: 'saved', key_revision: 2, keys: ['API_KEY', 'NEW'], warnings: [] }]] });
  await page.getByLabel('New key name').fill('NEW');
  await page.getByLabel('New key value').fill('v');
  await page.getByRole('button', { name: 'Add a key' }).click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  expect(calls.save[0].tools).toBeNull();
  expect('windows' in calls.save[0]).toBe(false);
});

test('the status line shows each state with its check time and Check again', async ({ page }) => {
  let mode = 'reachable';
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), winStatus: (n, body) => ({ wsl: true, status: Object.fromEntries(body.tools.map((t) => [t.id,
    mode === 'reachable' ? { state: 'reachable', note: 'after the restart', last: { reason: 'Windows didn\'t answer in time', at: new Date(Date.now() - 120000).toISOString() } }
      : mode === 'unreachable' ? { state: 'unreachable', reason: 'nothing on Windows is listening on port 8080' }
        : { state: 'unavailable', reason: 'Windows bridge not available' }])) }) });
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await expect(line(page, 'loc')).toContainText('after the restart');
  await expect(line(page, 'loc')).toContainText("Last connection refused: Windows didn't answer in time, 2 min ago");
  await expect(line(page, 'loc')).toContainText('checked just now');
  expect(calls.status).toHaveLength(1);
  expect(calls.status[0].tools).toEqual([{ id: '0', name: 'loc', type: 'http', url: 'http://localhost:8080/mcp' }]);
  expect(calls.status[0].token.key_revision).toBe(1);
  mode = 'unreachable';
  await line(page, 'loc').getByRole('button', { name: 'Check loc again' }).click();
  await expect(line(page, 'loc')).toContainText('Not reachable: nothing on Windows is listening on port 8080');
  mode = 'unavailable';
  await line(page, 'loc').getByRole('button', { name: 'Check loc again' }).click();
  await expect(line(page, 'loc')).toContainText('Not available: Windows bridge not available');
  expect(calls.status).toHaveLength(3);
  await sw(page, 'loc').uncheck();
  await expect(line(page, 'loc')).toBeEmpty();
  await sw(page, 'loc').check();
  await expect(line(page, 'loc')).toContainText('Not available');   // results do not expire
  expect(calls.status).toHaveLength(3);
});

test('a failed request says Couldn\'t check', async ({ page }) => {
  await open(page, { read: winRead({ windows: ['loc'] }), winStatus: () => [502, { error: 'machine unavailable' }] });
  await expect(line(page, 'loc')).toContainText("Couldn't check: machine unavailable");
});

test('after an opened pull request the reread clears the store and a stale reply is dropped', async ({ page }) => {
  let release;
  const held = new Promise((r) => { release = r; });
  const calls = await open(page, { read: winRead({ windows: ['loc', 'loc2'] }, { loc2: { type: 'http', url: 'http://localhost:9/x' } }),
    replies: [[200, { outcome: 'opened', key_revision: 1, keys: ['API_KEY'], pr_url: 'https://github.com/o/n/pull/5', warnings: [] }]],
    winStatus: async (n, body) => { if (n === 1) { await held; return { wsl: true, status: { 0: { state: 'unreachable', reason: 'old' } } }; } return answer('reachable')(n, body); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await sw(page, 'loc2').uncheck();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status a')).toBeVisible();
  release();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await expect(line(page, 'loc')).not.toContainText('old');
  expect(calls.status).toHaveLength(2);
});

test('two rows with the same name and different URLs each get their own result', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['a', 'b'] }, { a: { type: 'http', url: 'http://localhost:1/x' }, b: { type: 'http', url: 'http://localhost:2/x' } }),
    winStatus: (n, body) => ({ wsl: true, status: Object.fromEntries(body.tools.map((t) => [t.id, t.url.includes(':1/') ? { state: 'reachable' } : { state: 'unreachable', reason: 'closed' }])) }) });
  await tool(page, 'b').getByRole('button', { name: 'Edit b' }).click();
  await page.getByLabel('Name', { exact: true }).fill('a2');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(line(page, 'a')).toContainText('Reachable on Windows');
  await expect(line(page, 'a2')).toContainText('Not reachable: closed');
  const ids = calls.status.flatMap((c) => c.tools.map((t) => t.id));
  expect(new Set(calls.status[0].tools.map((t) => t.id)).size).toBe(calls.status[0].tools.length);
  expect(ids.length).toBeGreaterThanOrEqual(2);
});

test('Cancel, Keep changes, a reload and the Unity poll end with a line for the current values', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), winStatus: async (n, body) => { await new Promise((r) => setTimeout(r, 800)); return answer('reachable')(n, body); },
    unity: [{ command: 'uvx', fetch: { state: 'running' } }, { fetch: { state: 'ready' } }] });
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  await page.getByRole('button', { name: 'Cancel' }).first().click();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.pt-tools').getByText('Ready', { exact: true })).toBeVisible({ timeout: 10000 });
  await expect(page.locator('.pt-catalog').getByText('Ready', { exact: true })).toBeVisible();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await page.locator('#side-projects button[data-path="/tmp/proj-beta"]').click();
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await expect(tool(page, 'loc')).toBeVisible();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await expect(line(page, 'loc')).not.toContainText('Checking');
  expect(calls.status.length).toBeGreaterThanOrEqual(2);
});

test('a URL edited A to B to A before the check fires shows A\'s result; rename keeps the line; kind change hides it', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), winStatus: answer('reachable') });
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  const url = page.getByLabel('URL', { exact: true });
  await url.fill('http://localhost:8081/mcp');
  await url.fill('http://localhost:8080/mcp');
  await expect(page.locator('form.pt-form .pt-win-status')).toContainText('Reachable on Windows');
  await page.waitForTimeout(700);
  expect(calls.status).toHaveLength(1);
  await page.getByLabel('Name', { exact: true }).fill('loc-renamed');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(line(page, 'loc-renamed')).toContainText('Reachable on Windows');
  await tool(page, 'loc-renamed').getByRole('button', { name: 'Edit loc-renamed' }).click();
  await page.getByLabel('Kind', { exact: true }).selectOption('command');
  await expect(page.locator('form.pt-form .pt-win')).toBeHidden();
  await page.getByRole('button', { name: 'Cancel' }).first().click();
  await expect(line(page, 'loc-renamed')).toContainText('Reachable on Windows');
});

test('a reply that arrives after switching project or for an old URL is not applied', async ({ page }) => {
  let release;
  const held = new Promise((r) => { release = r; });
  const calls = await open(page, { read: winRead({ windows: ['loc'] }),
    winStatus: async (n, body) => { if (n === 1) { await held; return { wsl: true, status: { 0: { state: 'unreachable', reason: 'stale-reply' } } }; } return answer('reachable')(n, body); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await page.locator('#side-projects button[data-path="/tmp/proj-beta"]').click();
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  release();
  await page.waitForTimeout(300);
  await expect(line(page, 'loc')).not.toContainText('stale-reply');
});

test('a stale reply for an old URL is not applied', async ({ page }) => {
  let release;
  const held = new Promise((r) => { release = r; });
  const calls = await open(page, { read: winRead({ windows: ['loc'] }),
    winStatus: async (n, body) => { if (body.tools[0].url.includes(':8080')) { await held; return { wsl: true, status: { 0: { state: 'unreachable', reason: 'stale-reply' } } }; } return answer('reachable')(n, body); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await tool(page, 'loc').getByRole('button', { name: 'Edit loc' }).click();
  await page.getByLabel('URL', { exact: true }).fill('http://localhost:7000/mcp');
  await expect(page.locator('form.pt-form .pt-win-status')).toContainText('Reachable on Windows');
  release();
  await page.waitForTimeout(300);
  await expect(page.locator('form.pt-form .pt-win-status')).not.toContainText('stale-reply');
  await page.getByLabel('URL', { exact: true }).fill('http://localhost:8080/mcp');
  await expect(page.locator('form.pt-form .pt-win-status')).toContainText('Not reachable: stale-reply');
});

// ---- status timing: each test acts while a check is pending or inside the debounce ----------
const deferred = () => { let release; const promise = new Promise((r) => { release = r; }); return { promise, release }; };
const reply = (body, state, extra = {}) => ({ wsl: true, status: Object.fromEntries(body.tools.map((t) => [t.id, { state, ...extra }])) });
const formLine = (page) => page.locator('form.pt-form .pt-win-status');
const openEdit = async (page, name) => { await tool(page, name).getByRole('button', { name: `Edit ${name}` }).click(); };

test('timing: URL A to B to A inside the debounce shows A\'s stored result and sends no request for B', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), winStatus: (n, body) => reply(body, 'reachable', { note: 'from-A' }) });
  await expect(line(page, 'loc')).toContainText('from-A');
  await openEdit(page, 'loc');
  const url = page.getByLabel('URL', { exact: true });
  await url.fill('http://localhost:8081/mcp');
  await url.fill('http://localhost:8080/mcp');
  await expect(formLine(page)).toContainText('from-A');
  await page.waitForTimeout(800);
  expect(calls.status).toHaveLength(1);
  expect(calls.status.flatMap((c) => c.tools.map((t) => t.url)).some((u) => u.includes('8081'))).toBe(false);
});

test('timing: Keep changes before the debounce fires still ends on a result', async ({ page }) => {
  const calls = await open(page, { read: winRead(), winStatus: (n, body) => reply(body, 'reachable', { note: 'kept' }) });
  await openEdit(page, 'loc');
  await page.locator('form.pt-form').getByLabel('Runs on Windows').check();
  const t0 = Date.now();
  await page.getByRole('button', { name: 'Keep changes' }).click();
  expect(calls.status).toHaveLength(0);
  await expect(line(page, 'loc')).toContainText('kept');
  expect(calls.status).toHaveLength(1);
  expect(calls.statusAt[0] - t0).toBeGreaterThanOrEqual(300);
  await expect(line(page, 'loc')).not.toContainText('Checking');
});

test('timing: renaming during a check keeps the pending request and shows its result', async ({ page }) => {
  const gate = deferred();
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), winStatus: async (n, body) => { await gate.promise; return reply(body, 'reachable', { note: 'held-reply' }); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await openEdit(page, 'loc');
  await page.getByLabel('Name', { exact: true }).fill('renamed');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(line(page, 'renamed')).toContainText('Checking');
  gate.release();
  await expect(line(page, 'renamed')).toContainText('held-reply');
  await page.waitForTimeout(800);
  expect(calls.status).toHaveLength(1);
});

test('timing: changing kind away and back during a check never leaves the line on Checking', async ({ page }) => {
  const gate = deferred();
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), winStatus: async (n, body) => { if (n === 1) await gate.promise; return reply(body, 'reachable', { note: 'n' + n }); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await openEdit(page, 'loc');
  await page.getByLabel('Kind', { exact: true }).selectOption('command');
  await expect(page.locator('form.pt-form .pt-win')).toBeHidden();
  await page.getByLabel('Kind', { exact: true }).selectOption('http');
  await expect(formLine(page)).toContainText('Checking');
  gate.release();
  await expect(formLine(page)).toContainText('Reachable on Windows');
  await page.waitForTimeout(800);
  await expect(formLine(page)).not.toContainText('Checking');
  expect(calls.status.length).toBeLessThanOrEqual(2);
});

test('timing: a Unity poll re-render while a check is pending still ends on the held reply', async ({ page }) => {
  const gate = deferred();
  const calls = await open(page, { read: winRead({ windows: ['loc'] }), unity: [{ command: 'uvx', fetch: { state: 'running' } }, { fetch: { state: 'ready' } }],
    winStatus: async (n, body) => { await gate.promise; return reply(body, 'reachable', { note: 'after-poll' }); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.pt-tools').getByText('Getting MCP for Unity ready…')).toBeVisible();
  await expect(line(page, 'loc')).toContainText('Checking');
  // The poll fires after 3 s and repaints the tools while the status request is still held.
  await expect.poll(() => calls.unity.filter((c) => c.poll).length, { timeout: 10000 }).toBe(1);
  await expect(page.locator('.pt-tools').getByText('Ready', { exact: true })).toBeVisible();
  await expect(line(page, 'loc')).toContainText('Checking');
  expect(calls.status).toHaveLength(1);
  gate.release();
  await expect(line(page, 'loc')).toContainText('after-poll');
  await expect(line(page, 'loc')).not.toContainText('Checking');
  expect(calls.status).toHaveLength(1);
});

test('timing: a same-project reload while a check is pending drops the old reply and ends on a result', async ({ page }) => {
  const gate = deferred();
  const calls = await open(page, { read: winRead({ windows: ['loc'] }),
    replies: [[409, { outcome: 'refused', reason: 'changed since you opened it' }]],
    winStatus: async (n, body) => { if (n === 1) { await gate.promise; return reply(body, 'unreachable', { reason: 'old-reply' }); } return reply(body, 'reachable', { note: 'fresh' }); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await tool(page, 'db').getByRole('button', { name: 'Remove db' }).click();
  await page.getByRole('button', { name: 'Yes, remove db' }).click();
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.read.length).toBe(2);
  await expect(line(page, 'loc')).toContainText('fresh');
  gate.release();
  await page.waitForTimeout(400);
  await expect(line(page, 'loc')).not.toContainText('old-reply');
  await expect(line(page, 'loc')).toContainText('fresh');
  expect(calls.status).toHaveLength(2);
});

test('timing: a save clears the store and a reply to a request made before it is not stored', async ({ page }) => {
  const gate = deferred();
  // Only an opened pull request rereads the project (a plain save keeps the loaded state), so use it.
  const calls = await open(page, { read: winRead({ windows: ['loc'] }),
    replies: [[200, { outcome: 'opened', key_revision: 1, keys: ['API_KEY'], pr_url: 'https://github.com/o/n/pull/5', warnings: [] }]],
    winStatus: async (n, body) => { if (n === 1) { await gate.promise; return reply(body, 'unreachable', { reason: 'pre-save' }); } return reply(body, 'reachable', { note: 'post-save' }); } });
  await expect.poll(() => calls.status.length).toBe(1);
  await tool(page, 'db').getByRole('button', { name: 'Remove db' }).click();
  await page.getByRole('button', { name: 'Yes, remove db' }).click();
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status a')).toBeVisible();
  expect(calls.read).toHaveLength(2);
  await expect(line(page, 'loc')).toContainText('post-save');
  gate.release();
  await page.waitForTimeout(400);
  await expect(line(page, 'loc')).not.toContainText('pre-save');
  await expect(line(page, 'loc')).toContainText('post-save');
});

test('timing: two rows with the same name and different URLs go in one request with distinct ids', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: ['a', 'b'] }, { a: { type: 'http', url: 'http://localhost:1/x' }, b: { type: 'http', url: 'http://localhost:2/x' } }),
    winStatus: (n, body) => ({ wsl: true, status: Object.fromEntries(body.tools.map((t) => [t.id, t.url.includes(':1/') ? { state: 'reachable' } : { state: 'unreachable', reason: 'closed' }])) }) });
  await expect(line(page, 'a')).toContainText('Reachable on Windows');
  await expect(line(page, 'b')).toContainText('Not reachable: closed');
  // Both rows were due together, so one request carries both, with distinct ids and each own URL.
  expect(calls.status).toHaveLength(1);
  const sent = calls.status[0].tools;
  expect(sent).toHaveLength(2);
  expect(new Set(sent.map((t) => t.id)).size).toBe(2);
  expect(sent.map((t) => t.url).sort()).toEqual(['http://localhost:1/x', 'http://localhost:2/x']);
});

test('timing: same-name rows with different URLs go in one request, distinct ids, each shows its own result (card and form copy)', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: [] }, { a: { type: 'http', url: 'http://localhost:1/x' } }),
    winStatus: (n, body) => ({ wsl: true, status: Object.fromEntries(body.tools.map((t) => [t.id, t.url.includes(':1/') ? { state: 'reachable' } : { state: 'unreachable', reason: 'closed' }])) }) });
  await openEdit(page, 'a');
  await page.getByLabel('URL', { exact: true }).fill('http://localhost:2/x');
  await page.locator('form.pt-form').getByLabel('Runs on Windows').check();   // form copy: name a, URL :2
  await sw(page, 'a').check();                                                   // card: name a, URL :1 (still the saved value)
  await expect(formLine(page)).toContainText('Not reachable: closed');
  await expect(line(page, 'a')).toContainText('Reachable on Windows');
  expect(calls.status).toHaveLength(1);
  const sent = calls.status[0].tools;
  expect(sent).toHaveLength(2);
  expect(sent.every((t) => t.name === 'a')).toBe(true);
  expect(new Set(sent.map((t) => t.id)).size).toBe(2);
  expect(sent.map((t) => t.url).sort()).toEqual(['http://localhost:1/x', 'http://localhost:2/x']);
});

test('timing: two keys due in one debounce window go out in one request, not before it ends', async ({ page }) => {
  const calls = await open(page, { read: winRead({ windows: [] }, { loc2: { type: 'http', url: 'http://localhost:9002/mcp' } }), winStatus: (n, body) => reply(body, 'reachable') });
  const t0 = Date.now();
  await sw(page, 'loc').check();
  await page.waitForTimeout(100);
  await sw(page, 'loc2').check();
  await expect(line(page, 'loc')).toContainText('Reachable on Windows');
  await expect(line(page, 'loc2')).toContainText('Reachable on Windows');
  expect(calls.status).toHaveLength(1);
  expect(calls.status[0].tools.map((t) => t.url).sort()).toEqual(['http://localhost:8080/mcp', 'http://localhost:9002/mcp']);
  // Sent no sooner than the debounce after the later of the two (each restart of the timer), and so >= 500 after the first.
  expect(calls.statusAt[0] - t0).toBeGreaterThanOrEqual(400);
});

test('timing: a network abort says Couldn\'t check', async ({ page }) => {
  await open(page, { read: winRead({ windows: ['loc'] }), winStatus: () => [0, null] });
  await expect(line(page, 'loc')).toContainText("Couldn't check: ");
  await expect(line(page, 'loc')).not.toContainText('Checking');
});

test('folder tools show mixed and empty states', async ({ page }) => {
  await open(page, { read: readBody({ folder_tools: { notes: [], rows: [
    { name: 'search', source: 'project', kind: 'script', status: 'ok' },
    { name: 'browser', source: 'shared', kind: 'server', status: 'ok' },
    { name: 'bad<b>', source: 'shared', kind: null, status: 'invalid', reason: 'bad <b>reason</b>' },
    { name: 'missing', source: 'shared', kind: 'script', status: 'missing-program', reason: 'program missing' },
    { name: 'hidden', source: 'shared', kind: 'script', status: 'hidden', reason: 'hidden: this project has its own tool with the same name' },
  ] } }) });
  const list = page.locator('.pt-tools');
  await expect(list).toContainText('search');
  await expect(list).toContainText('This project');
  await expect(list).toContainText('Shared');
  await expect(tool(page, 'web')).toContainText('This project');
  await expect(list).toContainText('Working');
  await expect(list).toContainText("server tools don't work on Kimi or Pi");
  await expect(list).toContainText('bad<b>');
  await expect(list).toContainText('bad <b>reason</b>');
  await expect(list.locator('b')).toHaveCount(0);
  await expect(list).toContainText('program missing');
  await expect(list).toContainText('hidden: this project has its own tool with the same name');
  await expect(list.locator('.pt-tool:not([data-tool])').locator('button, input, select, textarea, [contenteditable]')).toHaveCount(0);
});

test('folder tools empty state', async ({ page }) => {
  await open(page, { read: readBody({ source: { state: 'ok', document: { mcpServers: {} } }, folder_tools: { rows: [], notes: [] } }) });
  await expect(page.locator('.pt-tools')).toContainText('No tools yet.');
});

test('unified active list renders folder tools alongside custom and Wheelchair servers', async ({ page }) => {
  await open(page, { read: readBody({
    source: { state: 'ok', document: { mcpServers: {
      web: { type: 'http', url: 'https://api.example.com/mcp' },
      unity: { command: 'uvx', args: ['--from', 'mcpforunityserver', 'mcp-for-unity', '--transport', 'stdio'] },
    } } },
    folder_tools: { notes: [], rows: [
      { name: 'build-assets', source: 'project', kind: 'script', status: 'ok', note: 'Builds game assets.' },
      { name: 'needs-key', source: 'project', kind: 'script', status: 'ok', keys: ['ASSET_KEY'], key_missing: ['ASSET_KEY'] },
      { name: 'design-library', source: 'shared', kind: 'server', status: 'ok', note: 'Searches design library.' },
    ] },
  }) });
  const list = page.locator('.pt-tools');
  const projectFolder = list.locator('.pt-tool:not([data-tool])', { hasText: 'build-assets' });
  const missingKeyFolder = list.locator('.pt-tool:not([data-tool])', { hasText: 'needs-key' });
  const sharedFolder = list.locator('.pt-tool:not([data-tool])', { hasText: 'design-library' });
  await expect(projectFolder).toContainText('This project');
  await expect(projectFolder).toContainText('Working');
  await expect(missingKeyFolder).toContainText('This project');
  await expect(missingKeyFolder).not.toContainText('Working');
  await expect(sharedFolder).toContainText('Shared');
  await expect(sharedFolder).toContainText("server tools don't work on Kimi or Pi");
  await expect(tool(page, 'web')).toContainText('This project');
  await expect(tool(page, 'unity')).toContainText('Wheelchair');
  await expect(tool(page, 'unity').getByRole('link', { name: 'Setup instructions' })).toBeVisible();
  await page.locator('#pt-browse-builtin').click();
  await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Added' })).toBeDisabled();
});

test('capture folder tool screens', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium' || !process.env.WHEELCHAIR_SCREENSHOTS);
  const capture = async name => { const file = path.join(runDir(), name); await page.screenshot({ path: file }); await fs.copyFile(file, path.join(process.env.WHEELCHAIR_SCREENSHOTS, name)); };
  const rows = [
    { name: 'search_docs', source: 'project', kind: 'script', status: 'ok' },
    { name: 'browser', source: 'shared', kind: 'server', status: 'ok' },
    { name: 'search_docs', source: 'shared', kind: 'script', status: 'hidden', reason: 'hidden: this project has its own tool with the same name' },
    { name: 'calendar', source: 'project', kind: 'server', status: 'invalid', reason: 'tool.json is missing "start"' },
  ];
  let mixed = true;
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { read: () => readBody({ folder_tools: { rows: mixed ? rows : [], notes: [] } }) });
  await capture('tools-mixed-phone.png');
  await page.setViewportSize({ width: 1280, height: 900 });
  await capture('tools-mixed-desktop.png');
  mixed = false;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#side-projects button[data-path="/tmp/proj-beta"]').click();
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await expect(page.locator('.pt-tools')).toContainText('No folder tools yet.');
  await capture('tools-empty-phone.png');
});

test('folder key status refresh preserves drafts and conflict retry uses the new revision', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const folder = { name: 'weather', source: 'project', kind: 'script', status: 'ok', key_missing: true, key_lines: ['needs key WEATHER_TOKEN, not set on this machine'] };
  const info = { name: 'WEATHER_TOKEN', stored: true, folder_usable: false, reason: 'value too short', tools: ['weather'] };
  const calls = await open(page, { read: readBody({ folder_tools: { rows: [
    { name: 'search_docs', source: 'project', kind: 'script', status: 'ok' }, folder,
    { name: 'browser', source: 'shared', kind: 'server', status: 'ok' },
    { name: 'search_docs', source: 'shared', kind: 'script', status: 'hidden', reason: 'hidden: this project has its own tool with the same name' },
  ], notes: [] }, key_info: [info] }), replies: [
    [409, { outcome: 'refused', reason: 'changed elsewhere' }],
    [200, { outcome: 'saved', key_revision: 3, keys: ['API_KEY', 'WEATHER_TOKEN'] }],
  ], keyStatus: n => ({ key_revision: n + 1, keys: ['API_KEY', 'WEATHER_TOKEN'], key_info: [info], folder_tools: { rows: [{ ...folder, key_missing: n === 1, key_lines: n === 1 ? folder.key_lines : ['uses keys: not available over MCP on Kimi or Pi'] }], notes: [] } }) });
  await expect(page.getByText(folder.key_lines[0])).toBeVisible();
  await expect(keyRow(page, 'WEATHER_TOKEN')).toContainText('used by weather');
  await expect(keyRow(page, 'WEATHER_TOKEN')).toContainText("can't be used by folder tools: value too short");
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://draft.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await keyRow(page, 'WEATHER_TOKEN').getByLabel('Value for WEATHER_TOKEN').fill('longvalue');
  await keyRow(page, 'WEATHER_TOKEN').getByRole('button', { name: 'Set WEATHER_TOKEN' }).click();
  await expect(page.locator('.pt-status')).toContainText('changed elsewhere; key status refreshed');
  await expect(tool(page, 'web')).toContainText('https://draft.example/mcp');
  await keyRow(page, 'WEATHER_TOKEN').getByLabel('Value for WEATHER_TOKEN').fill('longvalue');
  await keyRow(page, 'WEATHER_TOKEN').getByRole('button', { name: 'Set WEATHER_TOKEN' }).click();
  await expect(page.getByText(folder.key_lines[0])).toHaveCount(0);
  await expect(tool(page, 'web')).toContainText('https://draft.example/mcp');
  expect(calls.save[1].token.key_revision).toBe(2);
});

test('key writes apply their replies when key status is unavailable', async ({ page }) => {
  const calls = await open(page, { replies: [
    [200, { outcome: 'saved', key_revision: 2, keys: ['API_KEY', 'DB_TOKEN'] }],
    [200, { outcome: 'removed', key_revision: 3, keys: ['API_KEY'] }],
  ], keyStatus: () => [502, { outcome: 'failed', error: 'unavailable' }] });
  await keyRow(page, 'DB_TOKEN').getByLabel('Value for DB_TOKEN').fill('short');
  await keyRow(page, 'DB_TOKEN').getByRole('button', { name: 'Set DB_TOKEN' }).click();
  await expect(keyRow(page, 'DB_TOKEN').locator('.pt-chip')).toHaveText('set');
  await expect(page.locator('.pt-status')).toContainText('Saved');
  await keyRow(page, 'DB_TOKEN').getByRole('button', { name: 'Remove DB_TOKEN' }).click();
  await page.getByRole('button', { name: 'Yes, remove DB_TOKEN' }).click();
  await expect(keyRow(page, 'DB_TOKEN').locator('.pt-chip')).toHaveText('not set');
  await expect(page.locator('.pt-status')).toContainText('Key removed');
  expect(calls.remove[0].token.key_revision).toBe(2);
});

test('a key conflict keeps drafts even when status refresh fails', async ({ page }) => {
  const calls = await open(page, { replies: [[409, { outcome: 'refused', reason: 'changed elsewhere' }]], keyStatus: () => [502, { outcome: 'failed', error: 'unavailable' }] });
  await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://draft.example/mcp');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await keyRow(page, 'DB_TOKEN').getByLabel('Value for DB_TOKEN').fill('secret');
  await keyRow(page, 'DB_TOKEN').getByRole('button', { name: 'Set DB_TOKEN' }).click();
  await expect(page.locator('.pt-status')).toContainText('changed elsewhere; key status refreshed — try again');
  await expect(tool(page, 'web')).toContainText('https://draft.example/mcp');
  await expect(keyRow(page, 'DB_TOKEN').getByLabel('Value for DB_TOKEN')).toHaveValue('secret');
  expect(calls.read).toHaveLength(1);
});

test('shared project folder keys point to Settings and are absent from the project editor', async ({ page }) => {
  const line = 'needs key WEATHER_TOKEN, not set on this machine; set it in Settings, Shared tools, Shared keys';
  await open(page, { read: readBody({ folder_tools: { rows: [{ name: 'weather', source: 'project', kind: 'script', status: 'ok', key_missing: true, key_lines: [line] }], notes: [] }, key_info: [] }) });
  await expect(page.locator('.pt-tools')).toContainText(line);
  await expect(keyRow(page, 'WEATHER_TOKEN')).toHaveCount(0);
});

test('folder tool users appear beside server users and in removal confirmation', async ({ page }) => {
  await open(page, { read: readBody({ key_info: [{ name: 'API_KEY', stored: true, folder_usable: false, reason: 'value too short', tools: ['weather'] }] }) });
  const row = keyRow(page, 'API_KEY');
  await expect(row).toContainText('used by web, other-tool, weather');
  await expect(row).toContainText("can't be used by folder tools: value too short");
  await row.getByRole('button', { name: 'Remove API_KEY' }).click();
  await expect(row).toContainText('Tools on main using it: web, other-tool, weather.');
});

test('folder tool users remain visible when the project has no baseline', async ({ page }) => {
  await open(page, { read: readBody({ mode: 'keys-only', token: { project: '/p', baseline: null, key_revision: 1 }, source: null, references: {}, keys: ['TOKEN'], key_info: [{ name: 'TOKEN', stored: true, folder_usable: true, tools: ['weather'] }] }) });
  const row = keyRow(page, 'TOKEN');
  await expect(row).toContainText('used by weather');
  await row.getByRole('button', { name: 'Remove TOKEN' }).click();
  await expect(row).toContainText('Tools using it: weather.');
});

test('key-only writes retain unrelated pending values for a combined save', async ({ page }) => {
  const calls = await open(page, { replies: [
    [200, { outcome: 'saved', key_revision: 2, keys: ['API_KEY', 'DB_TOKEN', 'FRESH_KEY'] }],
    [200, { outcome: 'opened', key_revision: 3, keys: ['API_KEY', 'DB_TOKEN', 'FRESH_KEY'], pr_url: 'https://example.test/pr', warnings: [] }],
  ] });
  await page.locator('#pt-add').click();
  await page.getByLabel('Name', { exact: true }).fill('fresh');
  await page.getByLabel('Command', { exact: true }).fill('node');
  await page.getByRole('button', { name: 'Add a setting' }).click();
  await page.getByLabel('Setting name').fill('FRESH_KEY');
  await page.getByLabel('Setting kind').selectOption('key');
  await page.getByLabel('Value for the new key').fill('pending-value');
  await page.getByRole('button', { name: 'Add to the list' }).click();
  await keyRow(page, 'DB_TOKEN').getByLabel('Value for DB_TOKEN').fill('other-value');
  await keyRow(page, 'DB_TOKEN').getByRole('button', { name: 'Set DB_TOKEN' }).click();
  await expect(page.locator('.pt-status')).toContainText('Saved');
  await page.locator('#pt-save').click();
  await expect(page.locator('.pt-status a')).toHaveAttribute('href', 'https://example.test/pr');
  expect(calls.save[1].keys).toEqual({ FRESH_KEY: 'pending-value' });
  expect(calls.read).toHaveLength(2);
});

test('bound tools read immediately and Retry recovers a failed initial read', async ({ page }) => {
  const calls = await stub(page, { read: n => n === 1 ? [500, { error: 'unavailable' }] : readBody() });
  await openPage(page, context, '/app/projects?machine=hub&project=%2Ftmp%2Fproj-alpha&tab=settings');
  await expect(page.locator('.pt-picker, #pt-machine, #pt-project')).toHaveCount(0);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(tool(page, 'db')).toBeVisible();
  expect(calls.read.map(({ machine, path }) => ({ machine, path }))).toEqual([
    { machine: 'hub', path: '/tmp/proj-alpha' }, { machine: 'hub', path: '/tmp/proj-alpha' },
  ]);
});

test('save locks project switching while tab changes retain an open draft', async ({ page }) => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  try {
    const calls = await open(page, { gate });
    await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
    await page.getByLabel('URL', { exact: true }).fill('https://draft.example/mcp');
    await page.getByLabel('Value for API_KEY').fill('secret');
    await page.getByRole('button', { name: 'Set API_KEY' }).click();
    await expect.poll(() => calls.save.length).toBe(1);
    await expect(page.locator('#side-projects button:disabled')).toHaveCount(await page.locator('#side-projects button').count());
    await expect(page.locator('#project-picker')).toBeDisabled();
    const selectedUrl = page.url();
    await page.evaluate(() => {
      document.querySelectorAll('#side-projects button').forEach(button => button.dispatchEvent(new MouseEvent('click', { bubbles: true })));
      const picker = document.querySelector('#project-picker');
      picker.value = '';
      picker.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await expect(page).toHaveURL(selectedUrl);
    await expect(page.locator('#project-picker')).not.toHaveValue('');
    await page.getByRole('tab', { name: 'Work' }).click();
    await page.getByRole('tab', { name: 'Settings', exact: true }).click();
    await expect(page.getByLabel('URL', { exact: true })).toHaveValue('https://draft.example/mcp');
  } finally { release(); }
  await expect(page.locator('#project-picker')).toBeEnabled();
});

test('a late read from the previous project leaves the new mount usable', async ({ page }) => {
  let release;
  const held = new Promise(resolve => { release = resolve; });
  try {
    const calls = await stub(page, { read: async (_n, body) => { if (body.path === '/tmp/proj-alpha') await held; return readBody(); } });
    await openPage(page, context, '/app/projects?machine=hub&project=%2Ftmp%2Fproj-alpha&tab=settings');
    await expect.poll(() => calls.read.length).toBe(1);
    await page.locator('#side-projects button[data-path="/tmp/proj-beta"]').click();
    await page.getByRole('tab', { name: 'Settings', exact: true }).click();
    await expect(tool(page, 'web')).toBeVisible();
    const oldResponse = page.waitForResponse(response => response.url().endsWith('/api/project-tools/read') && response.request().postDataJSON().path === '/tmp/proj-alpha');
    release();
    await oldResponse;
    await expect.poll(() => calls.read.length).toBe(2);
    await expect(page.locator('#side-projects button:disabled')).toHaveCount(0);
    await expect(page.locator('#project-picker')).toBeEnabled();
    await tool(page, 'web').getByRole('button', { name: 'Edit web' }).click();
    await expect(page.getByLabel('URL', { exact: true })).toBeEnabled();
  } finally { release(); }
});

test('catalog toggles at desktop and phone widths and reports an empty registry', async ({ page }) => {
  await open(page, { read: readBody({ builtin_tools: [] }) });
  for (const size of [{ width: 1100, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    const browse = page.locator('#pt-browse-builtin');
    await expect(browse).toHaveAttribute('aria-expanded', 'false');
    await browse.click();
    await expect(page.locator('.pt-catalog')).toContainText('0 tools');
    await expect(page.locator('.pt-catalog')).toContainText('No built-in tools available on this machine.');
    await browse.click();
    await expect(page.locator('.pt-catalog')).toHaveCount(0);
  }
});

test('missing file accepts a built-in and reserves folder names', async ({ page }) => {
  const calls = await open(page, { read: readBody({ source: { state: 'missing', document: null }, folder_tools: { rows: [{ name: 'unity', source: 'project', kind: 'script', status: 'ok' }], notes: [] } }) });
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(tool(page, 'unity-2').locator('.mono.pt-chip')).toHaveText('unity-2');
  await page.locator('#pt-save').click();
  await expect.poll(() => calls.save.length).toBe(1);
  expect(calls.save[0].tools['unity-2'].command).toBe('uvx');
});

test('broken matching arguments do not mark an entry as a built-in', async ({ page }) => {
  await open(page, { read: readBody({ source: { state: 'ok', document: { mcpServers: { broken: { args: ['mcp-for-unity'] }, wrongType: { type: 'http', command: 'uvx', args: ['mcp-for-unity'] } } } } }) });
  await expect(tool(page, 'broken')).not.toContainText('Wheelchair');
  await expect(tool(page, 'wrongType')).not.toContainText('Wheelchair');
  await page.locator('#pt-browse-builtin').click();
  await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
});

test('prep locks save and repeat add, and repaints without fetch', async ({ page }) => {
  let release; const unityGate = new Promise(resolve => { release = resolve; });
  try {
    const calls = await open(page, { unityGate });
    await tool(page, 'db').getByRole('button', { name: 'Remove db' }).click();
    await page.getByRole('button', { name: 'Yes, remove db' }).click();
    await expect(page.locator('#pt-save')).toBeEnabled();
    const browse = page.locator('#pt-browse-builtin');
    await browse.focus();
    await page.keyboard.press('Enter');
    await expect(browse).toHaveAttribute('aria-expanded', 'true');
    await expect(browse).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(browse).toHaveAttribute('aria-expanded', 'false');
    await expect(browse).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(browse).toHaveAttribute('aria-expanded', 'true');
    await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
    await expect(page.locator('#pt-save')).toBeDisabled();
    await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true })).toBeDisabled();
    expect(calls.builtinPrep).toHaveLength(1);
    expect(calls.legacyUnityPrep).toHaveLength(0);
    release();
    await expect(tool(page, 'unity')).toContainText('Wheelchair');
    await expect(page.locator('#pt-save')).toBeEnabled();
    await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Added' })).toBeDisabled();
  } finally { release(); }
});

test('capture unified catalog screens', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium' || !process.env.WHEELCHAIR_SCREENSHOTS);
  await page.setViewportSize({ width: 1100, height: 900 });
  await open(page, { read: readBody({ folder_tools: { rows: [{ name: 'build-assets', source: 'project', kind: 'script', status: 'ok', note: 'Builds the project’s game assets.' }, { name: 'design-library', source: 'shared', kind: 'server', status: 'ok' }], notes: [] } }) });
  await page.locator('#pt-browse-builtin').click();
  await page.screenshot({ path: '/tmp/wc-t2-desktop.png' });
  await page.locator('#pt-browse-builtin').click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: '/tmp/wc-t2-phone.png' });
});

test('unrelated server name gets a suffix and removing a preset cancels polling', async ({ page }) => {
  const calls = await open(page, { read: readBody({ source: { state: 'ok', document: { mcpServers: { unity: { command: 'other' } } } } }), unity: [{ command: 'uvx', fetch: { state: 'running' } }] });
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(tool(page, 'unity-2').locator('.mono.pt-chip')).toHaveText('unity-2');
  await tool(page, 'unity-2').getByRole('button', { name: 'Remove unity-2' }).click();
  await page.getByRole('button', { name: 'Yes, remove unity-2' }).click();
  await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
  await page.waitForTimeout(3200);
  expect(calls.unity).toHaveLength(1);
});

test('poll failure shows fallback and remains added', async ({ page }) => {
  await open(page, { unity: [{ command: 'uvx', fetch: { state: 'running' } }, [503, { error: 'offline' }]] });
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.pt-catalog')).toContainText("Couldn't prepare MCP for Unity: offline", { timeout: 7000 });
  await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Added' })).toBeDisabled();
});

test('aborted preparation poll fails terminally and remains added', async ({ page }) => {
  const calls = await open(page, { unity: [{ command: 'uvx', fetch: { state: 'running' } }, [0, null]] });
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.pt-catalog')).toContainText("Couldn't prepare MCP for Unity: request failed", { timeout: 7000 });
  await expect(tool(page, 'unity')).toBeVisible();
  await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Added' })).toBeDisabled();
  expect(calls.unity.filter(c => c.poll)).toHaveLength(1);
  await page.waitForTimeout(3200);
  expect(calls.unity.filter(c => c.poll)).toHaveLength(1);
});

for (const mode of ['keys-only', 'unreadable', 'unreachable']) {
  test(mode + ' keeps folder tools and keys without editing controls', async ({ page }) => {
    await open(page, { read: readBody({ mode: mode === 'unreadable' ? 'tools' : mode, source: mode === 'unreadable' ? { state: 'unreadable', reason: 'broken' } : null, notice: 'Notice', folder_tools: { rows: [{ name: 'folder', source: 'shared', kind: 'script', status: 'ok', key_missing: true, key_lines: ['missing key'] }], notes: ['folder note'] } }) });
    await expect(page.locator('.pt-tools')).toContainText('folder note');
    await expect(page.locator('.pt-tools')).toContainText('Shared');
    await expect(page.locator('.pt-tools')).toContainText('missing key');
    await expect(page.locator('.pt-tools')).not.toContainText('Working');
    await expect(page.locator('#pt-add, #pt-browse-builtin, .pt-catalog')).toHaveCount(0);
    await expect(page.locator('.pt-keys')).toBeVisible();
  });
}

test('a matching custom draft submitted during prep is not duplicated', async ({ page }) => {
  let release; const unityGate = new Promise(resolve => { release = resolve; });
  try {
    await open(page, { unityGate });
    await page.locator('#pt-add').click();
    await page.getByLabel('Name', { exact: true }).fill('mine');
    await page.getByLabel('Command', { exact: true }).fill('uvx');
    await page.getByLabel('Arguments, one per line').fill('mcp-for-unity');
    await page.locator('#pt-browse-builtin').click();
    await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
    await page.getByRole('button', { name: 'Add to the list' }).click();
    release();
    await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Added' })).toBeDisabled();
    await expect(tool(page, 'mine')).toContainText('Wheelchair');
    await expect(tool(page, 'unity')).toHaveCount(0);
  } finally { release(); }
});

test('editing a preset away from its match cancels its poll', async ({ page }) => {
  const calls = await open(page, { unity: [{ command: 'uvx', fetch: { state: 'running' } }] });
  await page.locator('#pt-browse-builtin').click();
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).click();
  await tool(page, 'unity').getByRole('button', { name: 'Edit unity' }).click();
  await page.getByLabel('Arguments, one per line').fill('different');
  await page.getByRole('button', { name: 'Keep changes' }).click();
  await expect(page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true })).toBeEnabled();
  await page.waitForTimeout(3200);
  expect(calls.unity).toHaveLength(1);
});

test('Godot matches other pins and does not match Unity', async ({ page }) => {
  const godot = { id: 'godot', name: 'Godot AI', default_server_name: 'godot', match: { kind: 'stdio', args_include: ['godot-ai', 'attach'] }, prep: true };
  await open(page, { read: readBody({ builtin_tools: [UNITY, godot], source: { state: 'ok', document: { mcpServers: { game: { command: 'uvx', args: ['--from', 'godot-ai==9.0', 'godot-ai', 'attach'] } } } } }) });
  await page.locator('#pt-browse-builtin').click();
  const catalog = page.locator('.pt-catalog');
  await expect(catalog).toContainText('Godot AI');
  await expect(catalog).toContainText('Added');
  await expect(catalog.getByRole('button', { name: 'Add', exact: true })).toHaveCount(1);
});

const GODOT = { id: 'godot', name: 'Godot AI', default_server_name: 'godot', match: { kind: 'stdio', args_include: ['godot-ai'] }, machine_location: true };
const godotRead = () => readBody({ builtin_tools: [GODOT], source: { state: 'ok', document: { mcpServers: { godot: { command: 'uvx', args: ['godot-ai'] } } } } });
const automaticGodot = { supported: true, project_version: '4.8', saved: null, found: { path: 'C:\\Godot\\Godot.exe', version: '4.8' } };
test('Godot location survives repaints, retries and keyboard changes', async ({ page }) => {
  const calls = [];
  let releaseSave;
  const saveGate = new Promise(resolve => { releaseSave = resolve; });
  let reads = 0;
  await open(page, { read: { ...godotRead(), builtin_tools: [GODOT, UNITY] }, location: async body => {
    calls.push(body);
    if (body.action === 'read' && ++reads === 1) return [503, {}];
    if (body.action === 'save' && body.location === 'bad') return [400, { error: 'Choose an executable.' }];
    if (body.action === 'save') { await saveGate; return [200, { ...automaticGodot, saved: { path: body.location, version: '4.8' }, found: { path: body.location, version: '4.8' } }]; }
    return [200, automaticGodot];
  } });
  const card = tool(page, 'godot');
  await expect(card).toContainText('Could not check where Godot is on this PC.');
  await card.getByRole('button', { name: 'Try again' }).click();
  await expect(card).toContainText('found automatically');
  const change = card.getByRole('button', { name: 'Change Godot location' });
  await change.click();
  const input = card.getByLabel('Godot location on this PC');
  await expect(input).toHaveValue('C:\\Godot\\Godot.exe');
  await input.fill('bad'); await input.press('Enter');
  await expect(card.getByRole('alert')).toHaveText('Choose an executable.');
  await expect(input).toBeFocused();
  await input.fill('typed path'); await input.evaluate(el => el.setSelectionRange(2, 5));
  await page.locator('#pt-browse-builtin').evaluate(el => el.click());
  await page.locator('.pt-catalog').getByRole('button', { name: 'Add', exact: true }).evaluate(el => el.click());
  await expect(input).toHaveValue('typed path');
  await expect(input).toBeFocused();
  expect(await input.evaluate(el => [el.selectionStart, el.selectionEnd])).toEqual([2, 5]);
  await expect(card.getByRole('alert')).toHaveText('Choose an executable.');
  expect(reads).toBe(2);
  await input.press('Escape'); await expect(change).toBeFocused();
  await change.click(); await input.fill('C:\\Godot.exe'); await input.press('Enter');
  await expect(input).toBeDisabled();
  await tool(page, 'unity').getByRole('button', { name: 'Remove unity' }).evaluate(el => el.click());
  await page.getByRole('button', { name: 'Yes, remove unity' }).evaluate(el => el.click());
  await expect(input).toHaveValue('C:\\Godot.exe'); await expect(input).toBeDisabled();
  expect(reads).toBe(2);
  releaseSave();
  await expect(card).toContainText('(saved)'); await expect(change).toBeFocused();
  await change.click(); await card.getByRole('button', { name: 'Use automatic' }).click();
  await expect(card).toContainText('found automatically'); await expect(change).toBeFocused();
  await change.click(); await card.getByRole('button', { name: 'Cancel', exact: true }).click(); await expect(change).toBeFocused();
  expect(calls.map(c => c.action)).toEqual(['read', 'read', 'save', 'save', 'clear']);
});
test('Godot location wraps at phone width', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, { read: godotRead(), location: async () => [200, { ...automaticGodot, found: { path: 'C:\\' + 'long'.repeat(80) + '.exe', version: '4.8' } }] });
  await expect(tool(page, 'godot')).toContainText('found automatically');
  await tool(page, 'godot').getByRole('button', { name: 'Change Godot location' }).click();
  await noSideScroll(page);
});
test('capture Godot location card', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium' || !process.env.WHEELCHAIR_SCREENSHOTS);
  await open(page, { read: godotRead(), location: async body => body.action === 'save' ? [400, { error: 'Choose an executable.' }] : [200, automaticGodot] });
  const card = tool(page, 'godot');
  const capture = async name => { await card.scrollIntoViewIfNeeded(); const file = path.join(runDir(), name); await card.screenshot({ path: file }); await fs.copyFile(file, path.join(process.env.WHEELCHAIR_SCREENSHOTS, name)); };
  for (const [device, width] of [['desktop', 1100], ['phone', 390]]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(card).toContainText('found automatically');
    await capture(`godot-${device}-found.png`);
    await card.getByRole('button', { name: 'Change Godot location' }).click();
    await card.getByLabel('Godot location on this PC').fill('bad');
    await card.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(card.getByRole('alert')).toHaveText('Choose an executable.');
    await capture(`godot-${device}-error.png`);
    await card.getByRole('button', { name: 'Cancel', exact: true }).click();
  }
});
