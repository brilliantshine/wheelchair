#!/usr/bin/env python3
"""T9: starting branch on the thread page. Run once from the repository root.

Every old text must occur exactly once; nothing is written unless all of them do.
"""
import sys
from pathlib import Path

files = {}


def load(path):
    if path not in files:
        files[path] = Path(path).read_text(encoding='utf-8')
    return files[path]


def replace(path, old, new):
    text = load(path)
    count = text.count(old)
    if count != 1:
        sys.exit(f'{path}: expected one match, found {count}: {old[:80]!r}')
    files[path] = text.replace(old, new)


def after(path, anchor, extra):
    replace(path, anchor, anchor + extra)


def before(path, anchor, extra):
    replace(path, anchor, extra + anchor)


# ---- the picker: a fallback the caller already knows -------------------------------------------

PICKER = 'viewer/pages/branch-picker.js'
after(PICKER, "     useSetting: true,        // false where the value is itself the project setting (Projects)\n",
      "     fallback: undefined,     // given: the default choice stands for this branch, not the project\n"
      "                              // setting; null is the repository default (the saved idea form)\n")
after(PICKER, "    const useSetting = options.useSetting !== false;\n",
      "    const fixed = options.fallback !== undefined;\n")
replace(PICKER, "    let setting = null;       // the project setting\n",
        "    let setting = fixed ? options.fallback : null; // what the default choice names before the repository\n")
replace(PICKER, "      if (!answer && useSetting) saved = await readSetting();\n",
        "      if (!answer && useSetting && !fixed) saved = await readSetting();\n")
replace(PICKER, "      setting = answer ? answer.setting || null : saved;\n",
        "      setting = fixed ? options.fallback : answer ? answer.setting || null : saved;\n")
replace(PICKER, "      data = null;\n      setting = null;\n      close(false);\n",
        "      data = null;\n      setting = fixed ? options.fallback : null;\n      close(false);\n")

# ---- thread.html and thread.css ----------------------------------------------------------------

HTML = 'viewer/pages/thread.html'
after(HTML, '<link rel="stylesheet" href="/wheelchair/assets/pages/thread.css">\n',
      '<link rel="stylesheet" href="/wheelchair/assets/pages/branch-picker.css">\n')
before(HTML, '<script src="/wheelchair/assets/pages/thread.js" defer></script>\n',
       '<script src="/wheelchair/assets/pages/branch-picker.js" defer></script>\n')
after(HTML, '    <section id="stub-open" class="card" hidden></section>\n',
      '    <section id="base-problem" class="card amber" hidden></section>\n')

CSS = 'viewer/pages/thread.css'
after(CSS, "#stub-open h3 { margin-top: 0; }\n",
      "/* A first start that could not use its branch, and the branch fields it shares with the saved idea form. */\n"
      "#base-problem { margin: 12px 24px 0; }\n"
      "#base-problem h3 { margin-top: 0; }\n"
      "#base-problem > p { margin: 10px 0; overflow-wrap: anywhere; }\n"
      ".branch-row { min-width: 0; margin-bottom: 12px; }\n"
      ".branch-label { font-size: 12px; color: var(--dim); margin-bottom: 4px; }\n"
      ".branch-row.in-trouble .branch-trigger { border-color: var(--bad); }\n")
replace(CSS, "  #error, #stub-open { margin-left: 12px; margin-right: 12px; }",
        "  #error, #stub-open, #base-problem { margin-left: 12px; margin-right: 12px; }")

# ---- thread.js ----------------------------------------------------------------------------------

JS = 'viewer/pages/thread.js'
replace(JS, "const stubEl = $('stub-open');\n",
        "const stubEl = $('stub-open');\n  const baseEl = $('base-problem');\n")
after(JS, "  let stubBase = null, stubDraft = null, stubConflict = null, stubRecovery = null;\n",
      "  let stubFields = []; // the saved idea form's branch fields\n"
      "  let baseCard = null, baseRetrying = false, baseRetryError = ''; // the failed-start card\n")

# A message written while the start waits for another branch is held by the hub.
replace(JS, "const leadReachable = () => liveLead() || !!thread().project_lead || heldQueueOpen();",
        "const leadReachable = () => liveLead() || !!thread().project_lead || heldQueueOpen() || !!thread().base_problem;")
replace(JS, "canSend ? (t.restart_pending ? 'Message will queue until the new lead is ready' : messageLabel)",
        "canSend ? (t.base_problem ? 'Message will be held until the thread starts' : t.restart_pending ? 'Message will queue until the new lead is ready' : messageLabel)")

# Header: the branch, only where it differs from the repository's own default.
replace(JS, "    else (subLine || block).appendChild(el('div', 'meta', [\n",
        "    // Named only where both are known and differ; several repositories are named one by one.\n"
        "    const onBranches = (isMulti(t) ? t.multi_repo.repos : [t])\n"
        "      .filter((r) => r.default_branch && r.repository_default && r.default_branch !== r.repository_default)\n"
        "      .map((r) => (isMulti(t) ? r.alias + ' ' : '') + 'on ' + r.default_branch);\n"
        "    else (subLine || block).appendChild(el('div', 'meta', [\n")
# The declaration has to sit ahead of the if/else chain it feeds.
replace(JS, "    if (t.assistant) block.appendChild(el('div', 'meta', 'Across your projects'));\n",
        "    // Named only where both are known and differ; several repositories are named one by one.\n"
        "    const onBranches = (isMulti(t) ? t.multi_repo.repos : [t])\n"
        "      .filter((r) => r.default_branch && r.repository_default && r.default_branch !== r.repository_default)\n"
        "      .map((r) => (isMulti(t) ? r.alias + ' ' : '') + 'on ' + r.default_branch);\n"
        "    if (t.assistant) block.appendChild(el('div', 'meta', 'Across your projects'));\n")
replace(JS, "        \"    // Named only\"", "") if False else None
files[JS] = files[JS].replace(
    "    // Named only where both are known and differ; several repositories are named one by one.\n"
    "    const onBranches = (isMulti(t) ? t.multi_repo.repos : [t])\n"
    "      .filter((r) => r.default_branch && r.repository_default && r.default_branch !== r.repository_default)\n"
    "      .map((r) => (isMulti(t) ? r.alias + ' ' : '') + 'on ' + r.default_branch);\n"
    "    else (subLine || block)", "    else (subLine || block)")
replace(JS, "      where, lead ? 'lead' : '', PROVIDER_LABEL[t.provider] || t.cli, lead && lead.model, t.machine,\n",
        "      where, ...onBranches, lead ? 'lead' : '', PROVIDER_LABEL[t.provider] || t.cli, lead && lead.model, t.machine,\n")
replace(JS, "packageSummariesLoaded, Boolean(data.gallery)]);\n",
        "packageSummariesLoaded, Boolean(data.gallery), (t.multi_repo ? t.multi_repo.repos : [t]).map((r) => [r.default_branch, r.repository_default])]);\n")

# The pinned next-round card names its branch.
replace(JS, "          box.appendChild(el('span', 'progress-text', nextRoundWords(next)));\n",
        "          box.appendChild(el('span', 'progress-text', nextRoundWords(next)));\n"
        "          if (next.base?.length) {\n"
        "            const from = el('span', 'progress-text next-base', 'Starts from ');\n"
        "            next.base.forEach((branch, i) => { if (i) from.append(', '); from.append(el('code', '', branch)); });\n"
        "            box.appendChild(from);\n"
        "          }\n")

# The shared fields and the failed-start card.
before(JS, "  function canEditStub(t) {",
       r"""  // ---- the starting branch: the failed-start card, and the fields it shares with the saved idea form ----
  const machineOf = (t) => t.machine_key || t.machine;
  // Each repository with the base the hub holds for it; a single repository is `primary`.
  const baseMembers = (t) => (isMulti(t) ? t.multi_repo.repos : [{ alias: 'primary', path: t.project, default_branch: t.default_branch }])
    .map((r) => ({ alias: r.alias, path: r.path, base: r.default_branch || null }));
  function branchFields(into, t, prefix, optionsFor) {
    const members = baseMembers(t);
    return members.map((member, i) => {
      const field = el('div', 'branch-row');
      const label = el('div', 'branch-label', members.length > 1 ? 'Start from ' + member.alias : 'Start from');
      label.id = prefix + '-' + i;
      field.appendChild(label); into.appendChild(field);
      const row = { alias: member.alias, field, data: null };
      row.picker = window.BranchPicker.create(field, { labelledby: label.id, ...optionsFor(member), onLoad: (read) => { row.data = read; } });
      row.picker.load(machineOf(t), member.path);
      return row;
    });
  }
  const dropFields = (rows) => rows.forEach((row) => row.picker.destroy());

  function buildBaseCard(t, key) {
    baseEl.appendChild(el('h3', '', 'This thread has not started'));
    const message = el('p', 'base-message'); message.setAttribute('role', 'alert');
    const hint = el('p', 'base-hint dim');
    const fields = el('div', 'branch-rows');
    const error = el('p', 'card-error'); error.setAttribute('role', 'alert'); error.hidden = true;
    const actions = el('div', 'actions');
    const go = button('', 'primary base-go', retryBase);
    actions.appendChild(go);
    baseEl.append(message, hint, fields, error, actions);
    // Each picker opens on the base that was tried.
    const rows = branchFields(fields, t, 'base-field', (member) => ({ value: member.base }));
    return { key, message, hint, error, go, rows };
  }
  // Built once and updated in place, so a redraw never closes a picker or loses a pick.
  function renderBaseProblem() {
    const t = thread();
    // The hub clears the failure while it retries: the card stays until the answer is in.
    if (baseRetrying) return;
    const problem = !t.archived && !frozen() ? t.base_problem : null;
    baseEl.hidden = !problem;
    const key = problem ? JSON.stringify([machineOf(t), baseMembers(t).map((m) => [m.alias, m.path])]) : '';
    if (key !== (baseCard?.key || '')) {
      if (baseCard) dropFields(baseCard.rows);
      baseEl.textContent = ''; baseCard = null; baseRetryError = '';
      if (problem) baseCard = buildBaseCard(t, key);
    }
    if (!problem) return;
    const say = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    const unreachable = problem.code === 'unreachable';
    say(baseCard.message, problem.message);
    say(baseCard.hint, unreachable ? 'Try again with the same branch, or choose another one.' : 'Choose another branch, or create the missing one again.');
    // A retry that failed on its branch is already the message above.
    const error = baseRetryError === problem.message ? '' : baseRetryError;
    say(baseCard.error, error); baseCard.error.hidden = !error;
    say(baseCard.go, unreachable ? 'Try again' : baseCard.rows.length > 1 ? 'Start on these branches' : 'Start on this branch');
    baseCard.go.disabled = false;
    for (const row of baseCard.rows) row.field.classList.toggle('in-trouble', baseCard.rows.length > 1 && row.alias === problem.alias);
  }
  async function retryBase() {
    if (baseRetrying || !baseCard) return;
    const current = Object.fromEntries(baseMembers(thread()).map((m) => [m.alias, m.base]));
    const choice = {};
    for (const row of baseCard.rows) {
      const value = row.picker.value;
      if (value === current[row.alias]) continue;
      // The default entry is sent by name, so it overrides whatever was saved before.
      const pick = value || row.data?.setting || row.data?.default;
      if (pick) choice[row.alias] = pick;
    }
    baseRetrying = true; baseRetryError = '';
    baseCard.go.disabled = true; baseCard.go.textContent = 'Starting\u2026'; baseCard.error.hidden = true;
    try {
      await post(T + '/base', { base_choice: choice });
      sigs.stub = null; sigs.head = null;
      window.dispatchEvent(new Event('wc-threads-refresh'));
    } catch (e) { baseRetryError = e.message; }
    await poll(true);
    baseRetrying = false;
    renderBaseProblem();
  }

""")

# The saved idea edit form.
replace(JS, "    const text = stubField(form, 'Text', 'stub-edit-text', draft.text, true, recovery);\n",
        "    const text = stubField(form, 'Text', 'stub-edit-text', draft.text, true, recovery);\n"
        "    if (!recovery) {\n"
        "      const fields = el('div', 'stub-branches'); form.appendChild(fields);\n"
        "      const fallback = thread().base_fallback || {};\n"
        "      stubFields = branchFields(fields, thread(), 'stub-base', (member) => ({\n"
        "        value: stubDraft.base[member.alias], fallback: fallback[member.alias] ?? null,\n"
        "        onChange: (value) => { stubDraft.base[member.alias] = value; },\n"
        "      }));\n"
        "    }\n")
replace(JS, "        form.querySelectorAll('input, textarea, button').forEach((node) => { node.disabled = true; });\n",
        "        form.querySelectorAll('input, textarea, button').forEach((node) => { node.disabled = true; });\n"
        "        // Sent only when a pick changed; the fallback picked again clears the saved one.\n"
        "        const picked = Object.entries(stubDraft.base).filter(([, branch]) => branch);\n"
        "        const repicked = Object.keys(stubDraft.base).some((alias) => stubDraft.base[alias] !== stubBase.base[alias]);\n")
replace(JS, "          await put(T + '/stub', { title: rawTitle, context: rawText, expected_title: stubBase.title, expected_text: stubBase.text });\n",
        "          await put(T + '/stub', { title: rawTitle, context: rawText, expected_title: stubBase.title, expected_text: stubBase.text,\n"
        "            ...(repicked ? { base_choice: picked.length ? Object.fromEntries(picked) : null } : {}) });\n")
replace(JS, "attachments: Array.isArray(body.stub_attachments) ? body.stub_attachments.slice() : [] };\n",
        "attachments: Array.isArray(body.stub_attachments) ? body.stub_attachments.slice() : [], base: stubBase.base };\n")
replace(JS, "    const unopened = t.stub && !t.sessions.length && !t.archived;\n    stubEl.hidden = !unopened && !stubRecovery;\n",
        "    const unopened = t.stub && !t.sessions.length && !t.archived;\n"
        "    dropFields(stubFields); stubFields = [];\n"
        "    stubEl.hidden = !unopened && !stubRecovery;\n")
replace(JS, "      stubDraft = { title: stubBase.title, text: stubBase.text }; renderStub();\n",
        "      stubBase.base = Object.fromEntries(baseMembers(t).map((m) => [m.alias, thread().base_choice?.[m.alias] || null]));\n"
        "      stubDraft = { title: stubBase.title, text: stubBase.text, base: { ...stubBase.base } }; renderStub();\n")

# Opening a saved idea on a lost branch: the card says it, not the error banner.
replace(JS, "    } catch (e) { showError('Could not open: ' + e.message); }\n",
        "    } catch (e) {\n"
        "      await poll(true);\n"
        "      if (!thread().base_problem) showError('Could not open: ' + e.message);\n"
        "    }\n")

# A start that waits for a branch is not a lead that stopped.
replace(JS, "    const dead = !t.archived && !frozen() && !t.restart_pending && !followRecovery\n",
        "    const dead = !t.archived && !frozen() && !t.restart_pending && !followRecovery && !t.base_problem && !baseRetrying\n")
replace(JS, "Boolean(t.restart_pending), t.imported, startError, t.lead_start_error && t.lead_start_error.message,",
        "Boolean(t.restart_pending), t.imported, startError, t.base_problem, baseRetrying, t.lead_start_error && t.lead_start_error.message,")
before(JS, "    sync('wait', [waitingLine(), accountNames], renderWait);\n",
       "    renderBaseProblem();\n")

# ---- specs ---------------------------------------------------------------------------------------

STUB = 'viewer/test/app-edit-stub.spec.js'
replace(STUB, "'use strict';\nconst { test, expect } = require('@playwright/test');\n",
        "'use strict';\nconst fs = require('node:fs/promises');\nconst path = require('node:path');\n"
        "const { test, expect } = require('@playwright/test');\nconst { api } = require('./helpers/app.js');\n")
files[STUB] += r"""test('8 the branch: the fallback is its own option; a pick is saved, cleared again, and untouched sends nothing', async ({ page }) => {
  ctx.machine.branchAnswer = () => ({ status: 200, body: { default: 'main', branches: ['main', 'dev', 'release'] } });
  const setting = (branch) => api(ctx, '/settings/project-base-branch', { method: 'PUT', body: { project: '/tmp/project', branch } });
  expect((await setting('dev')).status).toBe(200);
  const t = await setup(page);
  const record = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${t.id}.json`), 'utf8'));
  const from = card(page).getByRole('button', { name: /^Start from/ });
  const option = (name) => card(page).getByRole('option').filter({ hasText: name });
  const sent = async () => {
    const request = page.waitForRequest((r) => r.method() === 'PUT' && r.url().endsWith('/stub'));
    await save(page).click();
    const body = (await request).postDataJSON();
    await expect(edit(page)).toBeVisible();
    return body;
  };
  await edit(page).click(); await expect(from).toHaveText('Project default (dev)');
  expect(await sent()).not.toHaveProperty('base_choice');
  await edit(page).click(); await from.click(); await option('release').click();
  expect((await sent()).base_choice).toEqual({ primary: 'release' });
  expect((await record()).base_choice).toEqual({ primary: 'release' });
  await edit(page).click(); await expect(from).toHaveText('release');
  expect(await sent()).not.toHaveProperty('base_choice');
  await edit(page).click(); await from.click(); await option('Project default (dev)').click();
  expect((await sent()).base_choice).toBeNull();
  expect(await record()).not.toHaveProperty('base_choice');
  // With no setting the fallback is the repository default.
  expect((await setting(null)).status).toBe(200);
  await page.reload(); await edit(page).click();
  await expect(from).toHaveText('Repository default (main)');
});
"""

HEAD = 'viewer/test/app-thread-header-menu.spec.js'
after(HEAD, "const { archiveFixture, RECEIPT_STATUS } = require('./helpers/archive-confirm-fixture');\n",
      "const { api } = require('./helpers/app.js');\n")
load(HEAD)
files[HEAD] += r"""
// ---- the starting branch ---------------------------------------------------------------------

// The machine's refusal of a start whose base it cannot use (machine/service.js).
const refuses = (branch, code = 'base_missing', message = `${branch} no longer exists on GitHub. Pick another branch or create it again.`) =>
  (input) => input.base_branch === branch && { status: 422, body: { error: message, code, branch } };
const baseCard = (page) => page.locator('#base-problem');
const startFrom = (page) => baseCard(page).getByRole('button', { name: /^Start from/ });
const go = (page) => baseCard(page).locator('.base-go');
const startBodies = () => ctx.machine.calls.filter((call) => call.method === 'POST' && call.path === '/v1/sessions').map((call) => call.body);
async function pick(page, trigger, name) {
  await trigger.click();
  await page.getByRole('combobox', { name: 'Find a branch' }).fill(name);
  await page.getByRole('listbox', { name: 'Branches' }).getByRole('option').filter({ hasText: name }).click();
}
async function makeThread(body) {
  ctx.machine.branchAnswer = () => ({ status: 200, body: { default: 'main', branches: ['main', 'dev', 'release'] } });
  await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['claude'] } });
  const made = await api(ctx, '/threads', { method: 'POST', body: { project: '/tmp/project', message: 'first words', ...body } });
  expect(made.status).toBe(201);
  return made.body;
}
async function failedStart(page) {
  ctx.machine.startFailure = refuses('gone');
  const made = await makeThread({ base_choice: { primary: 'gone' } });
  await open(page, made.id);
  await expect(baseCard(page)).toBeVisible();
  return made;
}

test('a start on a missing branch shows the message and picker; another branch starts the same thread', async ({ page }) => {
  ctx.machine.repositoryDefault = 'main';
  const made = await failedStart(page);
  await expect(baseCard(page).locator('.base-message')).toHaveText('gone no longer exists on GitHub. Pick another branch or create it again.');
  await expect(startFrom(page)).toHaveText('gone \u2014 no longer on GitHub');
  await expect(page.locator('#dead')).toBeHidden();
  // Messages can still be written: the hub holds them.
  await page.locator('#msg').fill('second words');
  const held = page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(`/threads/${made.id}/messages`));
  await page.locator('#send').click();
  expect((await held).status()).toBe(202);
  await pick(page, startFrom(page), 'dev');
  await go(page).click();
  await expect(baseCard(page)).toBeHidden();
  await expect(page).toHaveURL(new RegExp(`id=${made.id}`));
  await expect(page.locator('#head .meta')).toContainText('on dev');
  expect(startBodies().at(-1).base_branch).toBe('dev');
});

test('opening a saved idea on a deleted branch offers the picker and then starts', async ({ page }) => {
  ctx.machine.startFailure = refuses('gone');
  const made = await makeThread({ stub: true, base_choice: { primary: 'gone' } });
  await open(page, made.id);
  await page.locator('#stub-open').getByRole('button', { name: 'Open and start' }).click();
  await expect(baseCard(page).locator('.base-message')).toContainText('gone no longer exists on GitHub.');
  await expect(page.locator('#stub-open')).toBeHidden();
  await expect(page.locator('#error')).toBeHidden();
  await pick(page, startFrom(page), 'dev');
  await go(page).click();
  await expect(baseCard(page)).toBeHidden();
  expect(startBodies().at(-1).base_branch).toBe('dev');
});

test('a retry that fails shows the new message and keeps the pick; an unreachable GitHub retries the same branch', async ({ page }) => {
  await failedStart(page);
  ctx.machine.startFailure = refuses('dev');
  await pick(page, startFrom(page), 'dev');
  await go(page).click();
  await expect(baseCard(page).locator('.base-message')).toContainText('dev no longer exists on GitHub.');
  await expect(startFrom(page)).toHaveText('dev');
  // A failure that is not about the branch is said on the card too.
  ctx.machine.startFailure = () => ({ status: 422, body: { error: 'the machine refused' } });
  await go(page).click();
  await expect(baseCard(page).locator('.card-error')).toHaveText('the machine refused');
  await expect(startFrom(page)).toHaveText('dev');
  ctx.machine.startFailure = refuses('dev', 'unreachable', "Couldn't reach GitHub.");
  await go(page).click();
  await expect(baseCard(page).locator('.base-message')).toHaveText("Couldn't reach GitHub.");
  await expect(go(page)).toHaveText('Try again');
  ctx.machine.startFailure = null;
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/base'));
  await go(page).click();
  expect((await request).postDataJSON()).toEqual({ base_choice: {} });
  await expect(baseCard(page)).toBeHidden();
  expect(startBodies().at(-1).base_branch).toBe('dev');
});

test('several repositories have a picker each and send only the changed pick', async ({ page }) => {
  const made = await seed();
  await ctx.patch(made.id, (t) => {
    t.multi_repo = { id: 'g', name: 'Pair', primary: 'web', repos: [
      { alias: 'web', path: '/tmp/web', base_branch: 'dev', default_branch: 'dev' },
      { alias: 'api', path: '/tmp/api', base_branch: 'gone', default_branch: 'gone' }] };
    t.base_problem = { code: 'base_missing', message: 'api: gone no longer exists on GitHub. Pick another branch or create it again.', branch: 'gone', alias: 'api' };
    Object.assign(t.sessions[0], { status: 'failed', live: false });
  });
  await page.route('**/api/branches?*', (route) => route.fulfill({ json: { default: 'main', branches: ['main', 'dev', 'release'], setting: null } }));
  await open(page, made.id);
  const web = baseCard(page).getByRole('button', { name: /^Start from web/ });
  const other = baseCard(page).getByRole('button', { name: /^Start from api/ });
  await expect(web).toHaveText('dev');
  await expect(other).toContainText('gone');
  await expect(baseCard(page).locator('.branch-row.in-trouble')).toContainText('Start from api');
  await pick(page, other, 'release');
  const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/base'));
  await go(page).click();
  expect((await request).postDataJSON()).toEqual({ base_choice: { api: 'release' } });
});

test('a redraw, also while the retry is out, keeps the open picker and the pick', async ({ page }) => {
  const made = await failedStart(page);
  let retrying = false, release;
  const gate = new Promise((resolve) => { release = resolve; });
  // While the hub retries, its thread carries no failure.
  await page.route((url) => isChatPoll(url, made.id), async (route) => { const { response, json } = await fetchUnconditionalChat(route); if (retrying) delete json.thread.base_problem; await fulfillChatJson(route, response, json); });
  await page.route('**/api/threads/*/base', async (route) => { retrying = true; await gate; retrying = false; await route.continue(); });
  await startFrom(page).click();
  const search = page.getByRole('combobox', { name: 'Find a branch' });
  await expect(search).toBeFocused();
  await redraw(ctx, made.id, 'Redrawn once');
  await expect(page.locator('#head h1')).toHaveText('Redrawn once', { timeout: 10000 });
  await expect(search).toBeFocused();
  await search.fill('dev');
  await page.getByRole('option').filter({ hasText: 'dev' }).click();
  ctx.machine.startFailure = refuses('dev');
  await go(page).click();
  await redraw(ctx, made.id, 'Redrawn during the retry');
  await expect(page.locator('#head h1')).toHaveText('Redrawn during the retry', { timeout: 10000 });
  await expect(baseCard(page)).toBeVisible();
  await expect(go(page)).toBeDisabled();
  await expect(startFrom(page)).toHaveText('dev');
  release();
  await expect(baseCard(page).locator('.base-message')).toContainText('dev no longer exists on GitHub.');
  await expect(startFrom(page)).toHaveText('dev');
});

test('the header names the branch only where it differs from the repository default', async ({ page }) => {
  ctx.machine.repositoryDefault = 'main';
  const meta = page.locator('#head .meta');
  const differs = await makeThread({ base_choice: { primary: 'dev' } });
  await open(page, differs.id);
  await expect(meta).toContainText('on dev');
  // Either value absent: nothing.
  await ctx.patch(differs.id, (t) => { delete t.repository_default; });
  await expect(meta).not.toContainText('on dev', { timeout: 10000 });
  const same = await makeThread({ base_choice: { primary: 'main' } });
  await open(page, same.id);
  await expect(meta).toContainText('project');
  await expect(meta).not.toContainText('on main');
});

test('the header names each repository whose branch differs', async ({ page }) => {
  const made = await seed();
  const repo = (alias, base) => ({ alias, path: '/tmp/' + alias, default_branch: base, repository_default: 'main' });
  await overrideThread(page, made.id, { multi_repo: { name: 'Trio', primary: 'web', repos: [repo('web', 'dev'), repo('api', 'main'), repo('docs', 'release')] } });
  await open(page, made.id);
  await expect(page.locator('#head .meta')).toContainText('web on dev \u00b7 docs on release');
  await expect(page.locator('#head .meta')).not.toContainText('api on');
});

test('the pinned next-round card names its base, and says nothing without one', async ({ page }) => {
  const made = await seed();
  const next = { card: 'next-1', title: 'Search filters', work: 'plan', summary: 'Filters' };
  await ctx.patch(made.id, (t) => {
    t.cards.push({ id: 'next-1', kind: 'next_round', title: next.title, work: next.work, summary: next.summary, at: '2030-01-02T00:00:00.000Z', created_at: '2030-01-02T00:00:00.000Z', session: null, answered: false, system: true });
    t.pinned = { ...t.pinned, next_round: t.cards.at(-1) };
    t.next_round = { ...next, base: ['dev'], waiting: 'a helper is still working' };
  });
  await open(page, made.id);
  const pin = page.locator('#pinned .card-next_round');
  await expect(pin).toContainText('Starts from dev');
  await ctx.patch(made.id, (t) => { delete t.next_round.base; });
  await expect(pin).not.toContainText('Starts from', { timeout: 10000 });
  await expect(pin).toContainText('Search filters');
});
"""

for path, text in files.items():
    Path(path).write_text(text, encoding='utf-8')
print('applied to', ', '.join(files))
