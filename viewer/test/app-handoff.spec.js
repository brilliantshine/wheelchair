'use strict';
const { test, expect } = require('@playwright/test');
const { api } = require('./helpers/app');
const { validateHandoffFile } = require('../app/handoff');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');

test.use({ viewport: { width: 390, height: 844 } });
const senderPath = '**/api/linear-board/handoff*';
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  await signIn(page, ctx);
  await page.route(senderPath, route => route.fulfill({ json: { state: 'none' } }));
});
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
test.afterAll(async () => { await ctx?.close(); });

async function thread(page, changes = {}) {
  const made = await ctx.make({ cli: 'claude' });
  await page.route(isChatPoll, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    Object.assign(data.thread, changes); await fulfillChatJson(route, response, data);
  });
  return made.id;
}

test('export reason, confirmation and filename', async ({ page }) => {
  const id = await thread(page, { export: { ok: false, reason: 'Still busy.' } });
  await ctx.post(id, { kind: 'offer', summary: 'Plan this change.' });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await page.locator('#head-menu-toggle').click();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeDisabled();
  await expect(page.locator('#export-reason')).toHaveText('Still busy.');
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toHaveAttribute('title', 'Still busy.');
  const mobileLayout = await page.evaluate(() => {
    const pinned = document.querySelector('#pinned').getBoundingClientRect();
    const reason = document.querySelector('#export-reason').getBoundingClientRect();
    return { pinnedHeight: pinned.height, belowPinned: reason.top >= pinned.bottom };
  });
  expect(mobileLayout.pinnedHeight).toBeGreaterThan(0);
  expect(mobileLayout.belowPinned).toBe(true);
  await page.setViewportSize({ width: 1280, height: 844 });
  const desktopLayout = await page.evaluate(() => {
    const head = document.querySelector('#head').getBoundingClientRect();
    const pinned = document.querySelector('#pinned').getBoundingClientRect();
    const reason = document.querySelector('#export-reason').getBoundingClientRect();
    return { gap: Math.abs(pinned.top - head.bottom), belowPinned: reason.top >= pinned.bottom };
  });
  expect(desktopLayout.gap).toBeLessThanOrEqual(1);
  expect(desktopLayout.belowPinned).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.unroute(isChatPoll);
  await page.route(isChatPoll, async (route) => { const { response, json: data } = await fetchUnconditionalChat(route); data.thread.export = { ok: true }; await fulfillChatJson(route, response, data); });
  await page.route('**/api/threads/*/export', (route) => route.fulfill({ contentType: 'application/json', headers: { 'content-disposition': 'attachment; filename="work.json"' }, body: '{}' }));
  await page.reload(); await page.locator('#head-menu-toggle').click(); await page.getByRole('button', { name: 'Export', exact: true }).click();
  await expect(page.locator('#head')).toContainText('Export and hand off?');
  const download = page.waitForEvent('download'); const refreshed = page.waitForResponse((response) => isChatPoll(response.url()));
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('work.json'); await refreshed;
});

test('banner states, undo, download and retry', async ({ page }) => {
  const id = await thread(page, { handed_off: { at: '2026-01-01T00:00:00Z', head: 'a', stage: 'idea' } });
  let state = 'unchanged';
  await page.route('**/api/threads/*/handoff', (route) => route.fulfill({ json: { state, at: '2026-01-01T00:00:00Z', picked_up_at: '2026-01-02T00:00:00Z' } }));
  await page.route('**/api/threads/*/handoff-file', (route) => route.fulfill({ headers: { 'content-disposition': 'attachment; filename="again.json"' }, body: '{}' }));
  await page.route('**/api/threads/*/undo-handoff', (route) => route.fulfill({ status: 409, json: { error: 'Cannot undo.' } }));
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#handoff')).toContainText('Handed off');
  await page.getByRole('button', { name: 'Undo hand-off' }).click(); await expect(page.locator('#error')).toHaveText('Cannot undo.');
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Download the file again' }).click(); expect((await download).suggestedFilename()).toBe('again.json');
  for (const [next, text, undo] of [['moved', 'Picked up elsewhere', false], ['own-cancelled', 'An earlier cancelled import or undo is still being taken back; try again in a few minutes', true], ['inspect-failed', 'Handed off', true]]) {
    state = next; await page.reload(); await expect(page.locator('#handoff')).toContainText(text); await expect(page.getByRole('button', { name: 'Undo hand-off' })).toHaveCount(undo ? 1 : 0);
  }
  await page.unroute(isChatPoll);
  await page.route(isChatPoll, async (route) => { const { response, json: data } = await fetchUnconditionalChat(route); Object.assign(data.thread, { handoff_op: { kind: 'undo', last_error: 'Try later.', can_cancel: true } }); await fulfillChatJson(route, response, data); });
  await page.route('**/api/threads/*/retry-handoff', (route) => route.fulfill({ status: 409, json: { error: 'Retry failed.' } }));
  await page.route('**/api/threads/*/cancel-handoff', (route) => route.fulfill({ status: 409, json: { error: 'Cancel failed.' } }));
  await page.reload(); await expect(page.locator('#handoff-retry')).toContainText("The undo didn't finish."); await expect(page.locator('#handoff-retry')).toContainText('Try later.');
  await page.getByRole('button', { name: 'Retry', exact: true }).click(); await expect(page.locator('#error')).toHaveText('Retry failed.');
  page.once('dialog', (dialog) => dialog.accept()); await page.locator('#handoff-retry').getByRole('button', { name: 'Cancel' }).click(); await expect(page.locator('#error')).toHaveText('Cancel failed.');
});

test('imported history is collapsed and plain text', async ({ page }) => {
  const id = await thread(page, { imported: { at: '2026-01-01T00:00:00Z', history: [{ at: '2025-01-01', who: 'lead', text: '<b>hello</b>' }, { at: '2025-01-02', who: 'user', text: 'My message' }] } });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  const history = page.locator('#before-handoff'); await expect(history).not.toHaveAttribute('open'); await history.locator('summary').click();
  await expect(history).toContainText('2025-01-02 · You · My message');
  await expect(history).toContainText('2025-01-01 · lead · <b>hello</b>'); await expect(history.locator('b, button')).toHaveCount(0);
});

test('import opened and created use selected project and raw file', async ({ page }) => {
  await page.route('**/api/new-thread?*', (route) => route.fulfill({ json: { machine: 'hub', machines: ['hub'], default_folder: '', saved: [{ name: 'alpha', path: '/alpha' }], found: [], previous: [] } }));
  let outcome = 'opened'; let body;
  await page.route('**/api/threads/import?*', (route) => { body = route.request().postData(); return route.fulfill({ json: { outcome, id: 'abc', note: 'Already here.' } }); });
  await page.goto(`${ctx.server.url}/app/new`); await expect(page.locator('#nt-import')).toBeEnabled();
  await page.locator('#handoff-file').setInputFiles({ name: 'work.json', mimeType: 'application/json', buffer: Buffer.from('{"x":1}') });
  await expect(page.locator('#import-result')).toContainText('Already here.'); await expect(page.getByRole('link', { name: 'Open the thread' })).toHaveAttribute('href', /id=abc/); expect(body).toBe('{"x":1}');
  for (const next of ['created', 'advanced']) {
    outcome = next; await page.locator('#handoff-file').setInputFiles({ name: 'work.json', mimeType: 'application/json', buffer: Buffer.from('{}') }); await expect(page).toHaveURL(/id=abc/);
    if (next === 'created') { await page.goto(`${ctx.server.url}/app/new`); await expect(page.locator('#nt-import')).toBeEnabled(); }
  }
});

test('list shows handoff and dismisses notice', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await page.route('**/api/threads?view=list', async (route) => { const response = await route.fetch(); const data = await response.json(); data.threads.find((t) => t.id === made.id).handed_off = {}; data.revoke_notices = [{ thread_id: made.id, sha: 'abc', text: 'Notice.' }]; await route.fulfill({ response, json: data }); });
  await page.route('**/api/handoff-revokes/dismiss', (route) => route.fulfill({ json: { ok: true } }));
  await page.goto(`${ctx.server.url}/app/threads`); await expect(page.locator(`[data-id="${made.id}"]`)).toContainText('handed off');
  const req = page.waitForRequest('**/api/handoff-revokes/dismiss'); await page.getByRole('button', { name: 'Dismiss' }).click(); expect((await req).postDataJSON()).toEqual({ thread_id: made.id, sha: 'abc' }); await expect(page.getByText('Notice.')).toHaveCount(0);
});

test('undo succeeds and refreshes the thread', async ({ page }) => {
  const changes = { handed_off: { at: '2026-01-01T00:00:00Z', head: 'a', stage: 'idea' } };
  const id = await thread(page, changes);
  await page.route('**/api/threads/*/handoff', (route) => route.fulfill({ json: { state: 'unchanged', at: changes.handed_off.at } }));
  await page.route('**/api/threads/*/undo-handoff', (route) => { changes.handed_off = null; return route.fulfill({ json: { outcome: 'undone', id } }); });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#handoff')).toBeVisible();
  const refreshed = page.waitForResponse((r) => isChatPoll(r.url()));
  await page.getByRole('button', { name: 'Undo hand-off' }).click(); await refreshed;
  await expect(page.locator('#handoff')).toBeHidden();
});

for (const action of ['retry', 'cancel-advance', 'cancel-create']) {
  test(`${action} succeeds`, async ({ page }) => {
    const changes = { handoff_op: { kind: action === 'cancel-create' ? 'create' : 'advance', last_error: 'Waiting.', can_cancel: true } };
    const id = await thread(page, changes);
    const path = action === 'retry' ? 'retry-handoff' : 'cancel-handoff';
    await page.route(`**/api/threads/*/${path}`, (route) => { changes.handoff_op = null; return route.fulfill({ json: { outcome: action === 'retry' ? 'advanced' : 'cancelled', id } }); });
    await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
    await expect(page.locator('#handoff-retry')).toContainText('Waiting.');
    if (action === 'retry') {
      const refreshed = page.waitForResponse((r) => isChatPoll(r.url()));
      await page.getByRole('button', { name: 'Retry', exact: true }).click(); await refreshed;
      await expect(page.locator('#handoff-retry')).toBeHidden();
    } else {
      page.once('dialog', (dialog) => dialog.accept());
      if (action === 'cancel-create') {
        await page.locator('#handoff-retry').getByRole('button', { name: 'Cancel' }).click();
        await expect(page).toHaveURL(/\/app\/threads$/);
      } else {
        const refreshed = page.waitForResponse((r) => isChatPoll(r.url()));
        await page.locator('#handoff-retry').getByRole('button', { name: 'Cancel' }).click(); await refreshed;
        await expect(page.locator('#handoff-retry')).toBeHidden();
      }
    }
  });
}

test('unfinished undo shows retry without undo', async ({ page }) => {
  const id = await thread(page, { handed_off: { at: '2026-01-01T00:00:00Z', head: 'a', stage: 'idea' }, handoff_op: { kind: 'undo', last_error: 'Waiting.', can_cancel: true } });
  await page.route('**/api/threads/*/handoff', (route) => route.fulfill({ json: { state: 'undo-unfinished', last_error: 'Waiting.', can_cancel: true } }));
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#handoff-retry')).toContainText("The undo didn't finish.");
  await expect(page.getByRole('button', { name: 'Undo hand-off' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Retry', exact: true })).toBeVisible();
});

test('import cutoff keeps missing or invalid times and uses card creation time', async ({ page }) => {
  const id = await ctx.make({ cli: 'claude' }).then((made) => made.id);
  await page.route(isChatPoll, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    data.thread.imported = { at: '2026-01-01T00:00:00Z', history: [] };
    data.items = [{ type: 'human', at: '2025-01-01', text: 'old item' }, { type: 'human', text: 'untimed item' }, { type: 'human', at: 'invalid', text: 'invalid item' }];
    data.cards = [{ id: 'old', kind: 'offer', created_at: '2025-01-01', at: '2027-01-01', summary: 'old card' }, { id: 'new', kind: 'offer', created_at: '2027-01-01', at: '2025-01-01', summary: 'new card' }, { id: 'untimed', kind: 'offer', summary: 'untimed card' }]; data.pinned = [];
    await fulfillChatJson(route, response, data);
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#chat')).toContainText('untimed item'); await expect(page.locator('#chat')).toContainText('invalid item');
  await expect(page.locator('#chat')).toContainText('new card'); await expect(page.locator('#chat')).toContainText('untimed card');
  await expect(page.locator('#chat')).not.toContainText('old item'); await expect(page.locator('#chat')).not.toContainText('old card');
});

test('export refusal shows the sentence and closes confirmation', async ({ page }) => {
  const id = await thread(page, { export: { ok: true } });
  await page.route('**/api/threads/*/export', (route) => route.fulfill({ status: 409, json: { error: 'Export refused.' } }));
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await page.locator('#head-menu-toggle').click();
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  await expect(page.locator('#error')).toHaveText('Export refused.');
  await expect(page.getByRole('button', { name: 'Confirm', exact: true })).toHaveCount(0);
  await page.locator('#head-menu-toggle').click();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
});

test('failed handoff inspection keeps the banner and frozen controls', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await page.route(isChatPoll, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    data.thread.handed_off = { at: '2026-01-01T00:00:00Z', head: 'a', stage: 'idea' };
    data.thread.sessions.forEach((s) => { if (s.role === 'lead') s.live = false; });
    data.cards = [{ id: 'offer', kind: 'offer', at: '2026-01-01', summary: 'Frozen offer' }]; data.pinned = [];
    await fulfillChatJson(route, response, data);
  });
  await page.route('**/api/threads/*/handoff', (route) => route.fulfill({ status: 503, json: { error: 'Offline.' } }));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#handoff')).toContainText('Handed off');
  await expect(page.getByRole('button', { name: 'Undo hand-off' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download the file again' })).toBeVisible();
  await expect(page.locator('#msg')).toBeDisabled(); await expect(page.locator('#attach')).toBeDisabled();
  await expect(page.locator('#chat .card-offer button').first()).toBeDisabled(); await expect(page.locator('#dead')).toBeHidden();
});

test('retry has no Cancel when cancellation is unavailable', async ({ page }) => {
  const id = await thread(page, { handoff_op: { kind: 'advance', last_error: 'Waiting.', can_cancel: false } });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#handoff-retry')).toContainText('Waiting.');
  await expect(page.locator('#handoff-retry').getByRole('button', { name: 'Cancel' })).toHaveCount(0);
});

test('an import moving the cutoff redraws the chat even while text is selected', async ({ page }) => {
  const id = await ctx.make({ cli: 'claude' }).then((made) => made.id);
  let imported = false;
  await page.route(isChatPoll, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    if (imported) data.thread.imported = { at: '2026-01-01T00:00:00Z', history: [] };
    data.items = [{ type: 'human', at: '2025-01-01T00:00:00Z', text: 'old item' }, { type: 'human', at: '2027-01-01T00:00:00Z', text: 'new item' }];
    data.cards = []; data.pinned = [];
    await fulfillChatJson(route, response, data);
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#chat')).toContainText('old item');
  await page.evaluate(() => {
    const node = [...document.querySelectorAll('#chat *')].find((n) => n.childElementCount === 0 && n.textContent.includes('new item'));
    const range = document.createRange(); range.selectNodeContents(node);
    const selection = window.getSelection(); selection.removeAllRanges(); selection.addRange(range);
  });
  imported = true;
  await expect(page.locator('#chat')).not.toContainText('old item', { timeout: 15000 });
  await expect(page.locator('#chat')).toContainText('new item');
});

test('a message sent before an import does not come back as queued after it', async ({ page }) => {
  const id = await ctx.make({ cli: 'claude' }).then((made) => made.id);
  let imported = false;
  await page.route('**/api/threads/*/messages', (route) => route.fulfill({ status: 200, json: { ok: true } }));
  await page.route(isChatPoll, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    if (imported) {
      data.thread.imported = { at: '2026-01-01T00:00:00Z', history: [] };
      data.items = [{ type: 'human', at: '2025-01-01T00:00:00Z', text: 'sent before import' }];
    }
    data.cards = []; data.pinned = [];
    await fulfillChatJson(route, response, data);
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await page.locator('#msg').fill('sent before import');
  await page.locator('#send').click();
  await expect(page.locator('#chat .bubble.human.pending')).toContainText('sent before import');
  imported = true;
  await expect(page.locator('#chat .bubble.human.pending')).toHaveCount(0, { timeout: 15000 });
  await expect(page.locator('#chat')).not.toContainText('sent before import');
});

test('an import drops pending bubbles even without a transcript, and old text does not swallow a new message', async ({ page }) => {
  const id = await ctx.make({ cli: 'claude' }).then((made) => made.id);
  let stage = 0;
  await page.route('**/api/threads/*/messages', (route) => route.fulfill({ status: 200, json: { ok: true } }));
  await page.route(isChatPoll, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    if (stage >= 1) data.thread.imported = { at: '2026-01-01T00:00:00Z', history: [] };
    data.items = stage >= 1 ? [{ type: 'human', at: '2025-01-01T00:00:00Z', text: 'same words' }] : [];
    data.cards = []; data.pinned = [];
    await fulfillChatJson(route, response, data);
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await page.locator('#msg').fill('before the import'); await page.locator('#send').click();
  await expect(page.locator('#chat .bubble.human.pending')).toContainText('before the import');
  stage = 1;
  await expect(page.locator('#chat .bubble.human.pending')).toHaveCount(0, { timeout: 15000 });
  await page.locator('#msg').fill('same words'); await page.locator('#send').click();
  await page.waitForTimeout(3000);
  await expect(page.locator('#chat .bubble.human.pending')).toContainText('same words');
});

test('native export and undo recovery work while Linear status is held or unavailable', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, t => { t.slug = null; t.package = { created_at: '2026-01-01T00:00:00Z', rev: 0, confirmed_rev: null, items: [], finished_at: null }; t.sessions.forEach(s => { s.turn_ended = true; s.queue = []; }); });
  const status = { branch: `wc/${made.id}`, head: 'a'.repeat(40), repository: 'github.com/owner/repo', dirty: false };
  ctx.machine.handoffReplies.status = status; ctx.machine.handoffReplies.push = { head: status.head, repository: status.repository };
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click();
  await expect(page.getByRole('button', { name: 'Export', exact: true })).toBeEnabled({ timeout: 10000 });
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const download = page.waitForEvent('download'); await page.getByRole('button', { name: 'Confirm', exact: true }).click();
  const downloaded = await download; const content = JSON.parse(await require('node:fs/promises').readFile(await downloaded.path(), 'utf8'));
  expect(content.stage).toBe('package'); expect(content.thread.slug).toBeNull();
  expect(ctx.machine.calls.find(c => c.path === '/v1/handoff' && c.body.action === 'status').body).not.toHaveProperty('slug');

  ctx.machine.handoffReplies.inspect = { remote_tip: status.head, repository: status.repository, worktree_exists: false };
  ctx.machine.handoffReplies.known = { checked_out: [] };
  ctx.machine.handoffReplies['claim-commit'] = { result: 'failed', error: 'The fixture could not prepare the undo claim.' };
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route(senderPath, async route => {
    await held;
    await route.fulfill({ status: 503 });
  });
  const requested = page.waitForRequest(senderPath);
  try {
    await page.reload();
    await requested;
    await expect(page.locator('#handoff')).toContainText('Handed off');
    const again = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Download the file again' }).click();
    expect((await again).suggestedFilename()).toBe(downloaded.suggestedFilename());
    await expect(page.getByRole('button', { name: 'Undo hand-off' })).toBeVisible();
  } finally {
    release();
  }
  await page.getByRole('button', { name: 'Undo hand-off' }).click();
  await expect(page.locator('#error')).toContainText('The fixture could not prepare the undo claim.');
  const failed = page.waitForResponse(response => response.url().includes('/api/linear-board/handoff?') && response.status() === 503);
  await page.reload();
  await failed;
  const recovery = page.locator('#handoff-retry');
  await expect(recovery).toContainText("The undo didn't finish.");
  const retry = page.waitForResponse('**/api/threads/*/retry-handoff');
  await recovery.getByRole('button', { name: 'Retry', exact: true }).click();
  expect((await retry).status()).toBe(409);
  await expect(page.locator('#error')).toContainText('The fixture could not prepare the undo claim.');
  page.once('dialog', dialog => dialog.accept());
  await recovery.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(recovery).toBeHidden();
  await expect(page.locator('#handoff')).toContainText('Handed off');
});

test('Linear-frozen export waits for a receipt despite Git movement and a failed Linear status read', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, t => {
    t.handed_off = { kind: 'linear', head: 'a'.repeat(40), at: '2027-01-01T17:34:00Z', stage: 'approved' };
  });
  ctx.machine.handoffReplies.inspect = { remote_tip: 'b'.repeat(40), picked_up_at: '2027-01-01T17:42:00Z' };
  await page.route(senderPath, route => route.fulfill({ status: 503 }));
  const failed = page.waitForResponse(response => response.url().includes('/api/linear-board/handoff?') && response.status() === 503);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await failed;

  const git = await api(ctx, `/threads/${made.id}/handoff`);
  expect(git.body).toMatchObject({ state: 'moved' });
  await expect(page.locator('#handoff')).toBeHidden();
  await expect(page.getByText('Picked up elsewhere')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Pickup confirmation pending' })).toBeVisible();
  await expect(page.locator('#linear-handoff-footer')).toContainText('paused while Wheelchair checks for pickup');
  await expect(page.locator('#composer')).toBeHidden();
});

const recoverySha = 'b'.repeat(40);
const legacyExport = (slug = 'title') => ({ format: 'wheelchair-handoff', version: 1, exported_at: '2026-01-01T00:00:00Z', thread: { id: '0123456789ab', title: 'Title', slug }, repository: 'github.com/a/b', branch: 'wc/0123456789ab', head: 'a'.repeat(40), stage: 'approved', history: [] });
const recoveryWarning = 'Some earlier mockups could not be restored from the plan.';
function scriptImport({ transient = false } = {}) {
  const file = legacyExport();
  Object.assign(ctx.machine.handoffReplies, {
    inspect: { repository: file.repository, remote_has_branch: true, remote_contains_head: true, remote_tip: file.head, plan_status: 'approved', worktree_exists: false },
    known: { known: false, local_branch: false, checked_out: [] },
    'claim-commit': { sha: recoverySha }, 'claim-push': { result: 'landed' }, running: { names: [] }, 'set-branch': { result: 'ok' }, reopen: { result: 'ok' },
  });
  const fake = require('./helpers/handoff-plan.js').call({ [recoverySha]: { 'PLAN.md': '# Mockups\nAgreed.\n- artifacts/missing.html — artifacts/missing.html (800 x 600)\n' } });
  for (const action of ['read', 'check-mockups']) ctx.machine.planReplies[action] = async (input) => {
    if (transient && action === 'read') { transient = false; return { status: 503, body: { error: 'Temporary failure' } }; }
    try { return await fake(null, null, null, input); } catch (error) { return { status: error.status, body: { error: error.message } }; }
  };
}
async function importLegacy(page, file = legacyExport(), transient = false) {
  await page.route('**/api/new-thread?*', (route) => route.fulfill({ json: { machine: 'hub', machines: ['hub'], default_folder: '', saved: [{ name: 'project', path: '/tmp/project' }], found: [], previous: [] } }));
  await page.goto(`${ctx.server.url}/app/new`);
  await expect(page.locator('#nt-import')).toBeEnabled();
  await page.locator('#handoff-file').setInputFiles({ name: 'work.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
  if (transient) { await expect(page.locator('#form-error')).toContainText('Temporary failure'); await page.goto(`${ctx.server.url}/app/thread?id=0123456789ab`); }
  else await expect(page).toHaveURL(/\/app\/thread\?id=0123456789ab/);
}
test('legacy import shows recovery warning after automatic redirect', async ({ page }) => {
  scriptImport(); await importLegacy(page);
  await expect(page.locator('#gallery-warning')).toBeVisible(); await expect(page.locator('#gallery-warning')).toHaveText(recoveryWarning);
});
test('legacy import shows recovery warning after Retry', async ({ page }) => {
  scriptImport({ transient: true }); await importLegacy(page, legacyExport(), true);
  await expect(page.locator('#handoff-retry')).toBeVisible();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(page.locator('#gallery-warning')).toBeVisible(); await expect(page.locator('#gallery-warning')).toHaveText(recoveryWarning);
});
test('slugless coordinator import has no warning or gallery', async ({ page }) => {
  scriptImport(); await importLegacy(page, { ...legacyExport(null), version: 4, stage: 'package', package: { created_at: '2026-01-01T00:00:00Z', rev: 0, confirmed_rev: null, items: [], finished_at: null } });
  await expect(page.locator('#gallery-warning')).toBeHidden();
  await expect(page.locator('.gallery')).toHaveCount(0);
  expect(ctx.machine.calls.filter(c => c.path === '/v1/plan-files')).toHaveLength(0);
});

async function advanceFromPage(page, file) {
  ctx.machine.handoffReplies.inspect = { ...ctx.machine.handoffReplies.inspect, relation: 'ahead' };
  const response = await page.evaluate(async ({ url, file }) => {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(file) });
    return { status: r.status, body: await r.json() };
  }, { url: `${ctx.server.url}/api/threads/import?machine=hub&project=%2Ftmp%2Fproject`, file });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(response.body.outcome).toBe('advanced');
}

async function warningDestination(page) {
  scriptImport(); await importLegacy(page);
  await expect(page.locator('#gallery-warning')).toBeVisible(); await expect(page.locator('#gallery-warning')).toHaveText(recoveryWarning);
  await ctx.patch('0123456789ab', t => { t.sessions = []; t.checkout_sha = 'c'.repeat(40); });
}

test('warning clears by poll after local publication', async ({ page }) => {
  await warningDestination(page);
  // The gallery operation writes the version, current and cleared warning together.
  await ctx.patch('0123456789ab', t => { t.gallery.warning = null; });
  await expect(page.locator('#gallery-warning')).toBeHidden({ timeout: 15000 });
});

test('warning clears after advance with a published current version', async ({ page }) => {
  await warningDestination(page);
  const member = { id: 'published-card', kind: 'artifact', plan: 'title', artifact: 'published', title: 'Published', format: 'mockup', width: 800, height: 600, at: '2026-01-01T00:00:00Z' };
  const version = { id: 'published-version', label: null, origin: 'publication', created_at: member.at, members: [member.id] };
  await advanceFromPage(page, { ...legacyExport(), version: 4, gallery: { members: [member], versions: [version], current: version.id } });
  await expect(page.locator('#gallery-warning')).toBeHidden({ timeout: 15000 });
});

for (const [name, unchanged] of [['unchanged', true], ['new', false]]) {
  test(`returning older export selects ${name} agreement in gallery and shortcut`, async ({ page }) => {
    await warningDestination(page);
    const id = '0123456789ab'; const before = 'c'.repeat(40);
    const plan = name => `# Mockups\nAgreed.\n- graphs/${name}.html — ${name} (800 x 600)\n`;
    const fake = require('./helpers/handoff-plan.js').call({
      [before]: { 'PLAN.md': plan(unchanged ? 'incoming' : 'previous') },
      [recoverySha]: { 'PLAN.md': plan('incoming'), 'graphs/incoming.html': '<h1>Incoming</h1>' },
    });
    for (const action of ['read', 'check-mockups']) ctx.machine.planReplies[action] = async input => {
      try { return await fake(null, null, null, input); } catch (error) { return { status: error.status, body: { error: error.message } }; }
    };
    const old = { id: 'old-member', kind: 'diagram', plan: 'title', graph: 'old', title: 'Old member', format: 'mockup', width: 800, height: 600, at: '2025-01-01T00:00:00Z' };
    await ctx.patch(id, t => { t.cards.push(old); t.gallery = { versions: [{ id: 'existing', label: null, origin: 'publication', members: [old.id], created_at: old.at }], current: 'existing', publications: {}, recoveries: {}, warning: null }; });
    await advanceFromPage(page, legacyExport());
    const chat = await page.evaluate(async id => (await (await fetch(`/api/threads/${id}/chat`)).json()).thread.gallery, id);
    const current = chat.versions.find(v => v.id === chat.current);
    expect(chat.current === 'existing').toBe(unchanged);
    const title = unchanged ? 'Old member' : 'incoming';
    expect(current.members).toHaveLength(1);
    const fs = require('node:fs/promises'); const path = require('node:path');
    const worktree = path.join(ctx.state, 'return-worktree');
    const dir = path.join(worktree, 'docs/plans/title/graphs'); await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, 'old.html'), '<h1 id=old-picture>Old picture</h1>');
    await ctx.patch(id, t => { t.worktree = worktree; });
    await page.reload();
    const gallery = page.locator('.gallery');
    await expect(gallery.locator('.gallery-title')).toHaveText(title);
    await expect(gallery.locator('.gallery-version')).toHaveText(unchanged ? 'Version 1 · Latest' : 'Agreed mockups · Latest');
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    await expect(gallery.locator('.gallery-title')).toHaveText(title);
    await expect(gallery.locator('.gallery-version')).toHaveText(unchanged ? 'Version 1 · Latest' : 'Agreed mockups · Latest');
    await page.goto(`${ctx.server.url}/app/picture?thread=${id}&card=${old.id}`);
    await expect(page.locator('#picture-title')).toHaveText('Old member');
    await expect(page.frameLocator('#picture iframe').locator('#old-picture')).toHaveText('Old picture');
  });
}

const senderTitle = 'Retry failed invoice webhooks';
const senderDestination = {
  issue: { identifier: 'HB-418', title: senderTitle, url: 'https://linear.example/harbor/issue/HB-418' },
  workspace: { name: 'Harbor Engineering' }, assignee: { name: 'Priya Nair' },
};
const senderFilename = 'handoff-hb-418-retry-webhooks.json';
const senderHistory = [
  { who: 'user', at: '2027-01-01T16:52:00Z', text: 'Use exponential backoff capped at 30 minutes and keep the idempotency key stable across retries.' },
  { who: 'lead', at: '2027-01-01T17:18:00Z', text: 'Updated the queue schema and wired retry scheduling into webhook-worker.js. All 12 tests pass.' },
  { who: 'user', at: '2027-01-01T17:26:00Z', text: 'Leave dead-letter alerts out of this round so we can ship the retry loop first.' },
];
const senderContents = {
  gallery: {
    members: ['overview', 'details'].map(name => ({
      id: name, kind: 'artifact', plan: 'retry-webhooks', artifact: name + '.html',
      title: name, format: 'mockup', width: 390, height: 844, at: senderHistory[0].at,
    })),
    versions: [], current: null, groups: { replies: [], agreements: [], approvals: [] },
  },
  lessons: [{ role: 'lead', text: 'Synthetic lesson visible in the exact JSON.', saved_by: 'agent', saved_at: senderHistory[0].at }],
};

function senderPreview(id, preview_id, contents = {}) {
  const snapshot = {
    format: 'wheelchair-handoff', version: 7, exported_at: '2027-01-01T17:34:00Z',
    thread: { id, title: senderTitle, slug: 'retry-webhooks' },
    repository: 'github.com/harbor/billing', branch: 'wc/retry-webhooks/' + id,
    head: '9d41e2f' + '0'.repeat(33), stage: 'approved',
    history: [...senderHistory, { who: 'lead', at: '2027-01-01T17:33:00Z', text: 'Fourth synthetic history entry.' }]
      .map(entry => ({ ...entry, kind: 'message' })),
    ...contents,
    linear: { workspace_id: 'workspace-id', issue_id: 'issue-id', assignee_id: 'assignee-id', export_id: preview_id + '-export' },
  };
  const serialized = JSON.stringify(snapshot);
  expect(validateHandoffFile(serialized).ok).toBe(true);
  return { preview_id, history: snapshot.history, bytes: Buffer.byteLength(serialized), export: snapshot };
}

async function captureSender(page, state) {
  if (process.env.WC_SENDER_CAPTURE_DIR) {
    await page.screenshot({ path: require('node:path').join(process.env.WC_SENDER_CAPTURE_DIR, state + '.png') });
  }
}

test('Linear sender reviews a specific file and sees pickup after sharing', { tag: '@firefox' }, async ({ page }) => {
  const shared_at = '2027-01-01T17:34:00Z';
  const picked_up_at = '2027-01-01T17:42:00Z';
  const id = await ctx.make({ cli: 'claude', title: senderTitle, project: '/tmp/harbor-billing' }).then(thread => thread.id);
  const preview = senderPreview(id, 'synthetic-preview-id', senderContents);
  const senderExport = preview.export;
  await ctx.timedTranscript(id, senderHistory.slice(0, 2).map(({ who, text, at }) => [who === 'user' ? 'human' : 'assistant', text, at]));
  await ctx.post(id, { kind: 'progress', stage: 'build', done: 2, total: 4, machines: ['build-box'], choice_waiting: false });
  let state = 'busy';
  const posts = [];
  await page.route(isChatPoll, async route => {
    const { response, json } = await fetchUnconditionalChat(route);
    const handedOff = ['shared', 'picked_up'].includes(state);
    Object.assign(json.thread, {
      title: senderTitle, slug: 'retry-webhooks', branch: senderExport.branch, round_number: 1,
      status: { key: 'building', label: 'Building' }, export: { ok: state === 'ready' },
      handed_off: handedOff ? { kind: 'linear', head: '9d41e2f', at: shared_at, stage: 'approved' } : null,
    });
    if (handedOff) {
      json.pinned = [];
      json.cards = json.cards.filter(card => card.kind !== 'progress');
    }
    await fulfillChatJson(route, response, json);
  });
  const status = () => ({
    ...senderDestination, state,
    ...(state === 'busy' && { reason: 'Building and checking must finish before sharing is possible, and the pull request must still be open.' }),
    ...(state === 'shared' && { can_undo: true, shared_at, filename: senderFilename }),
    ...(state === 'picked_up' && { shared_at, picked_up_at }),
  });
  await page.route(senderPath, async route => {
    if (route.request().method() === 'GET') {
      expect(new URL(route.request().url()).searchParams.get('thread')).toBe(id);
      return route.fulfill({ json: status() });
    }
    const body = route.request().postDataJSON();
    posts.push(body);
    if (body.action === 'preview') return route.fulfill({ json: {
      ...preview, ...senderDestination, filename: senderFilename,
    } });
    expect(body).toEqual({ thread: id, action: 'approve', preview_id: 'synthetic-preview-id' });
    state = 'shared';
    return route.fulfill({ json: status() });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  const card = page.locator('#linear-handoff');
  const review = page.getByRole('button', { name: 'Review & share…' });
  await expect(card).toContainText('Building and checking must finish');
  await expect(review).toBeDisabled();
  await captureSender(page, 'offer-busy');
  state = 'ready';
  await expect(review).toBeEnabled({ timeout: 10000 });
  await review.click();
  const dialog = page.getByRole('dialog', { name: 'Attach handoff to HB-418' });
  await expect(dialog).toContainText('Workspace-wide link');
  await expect(dialog).toContainText('Harbor Engineering');
  await expect(dialog).toContainText('Priya Nair');
  await expect(dialog).toContainText(senderExport.branch + ' @ 9d41e2f');
  await expect(dialog.getByText('Plus 2 mockups & 1 thread lesson', { exact: true })).toBeVisible();
  expect(posts).toEqual([{ thread: id, action: 'preview' }]);
  await captureSender(page, 'review-approval');
  await dialog.getByRole('button', { name: 'Inspect full file' }).click();
  await expect(dialog.locator('pre')).toBeFocused();
  expect(JSON.parse(await dialog.locator('pre').textContent())).toEqual(senderExport);
  await page.keyboard.press('Tab');
  const readAll = dialog.getByText('Read all 4 entries');
  await expect(readAll).toBeFocused();
  await page.keyboard.press('Enter');
  const lastEntry = dialog.getByText('Fourth synthetic history entry.', { exact: true });
  await lastEntry.scrollIntoViewIfNeeded();
  await expect(lastEntry).toBeInViewport();
  const body = dialog.locator('.lh-sheet-body');
  expect(await body.evaluate(node => node.scrollTop)).toBeGreaterThan(0);
  expect(await body.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(dialog.getByRole('button', { name: 'Approve & attach to HB-418' })).toBeInViewport();
  const previewDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download JSON' }).click();
  const previewFile = await previewDownload;
  expect(previewFile.suggestedFilename()).toBe(senderFilename);
  expect(await require('node:fs/promises').readFile(await previewFile.path(), 'utf8')).toBe(JSON.stringify(senderExport));
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(review).toBeFocused();
  expect(posts).toHaveLength(1);
  await review.click();
  await dialog.getByRole('button', { name: 'Approve & attach to HB-418' }).click();
  await expect(card).toContainText('Attached · Waiting for pickup');
  await expect(card).toContainText(senderFilename);
  await expect(page.locator('#handoff')).toBeHidden();
  await expect(card.getByRole('button', { name: 'Undo hand-off' })).toBeVisible();
  await expect(card.getByRole('link', { name: 'View in Linear' })).toHaveAttribute('href', senderDestination.issue.url);
  await expect(card.getByRole('link', { name: 'Download file' })).toBeVisible();
  await expect(card).toContainText('Anyone who already has the file link');
  await expect(page.locator('#composer')).toBeHidden();
  await captureSender(page, 'shared');
  state = 'picked_up';
  await expect(card).toContainText('Priya Nair picked up this handoff', { timeout: 10000 });
  await expect(card.getByRole('button', { name: 'Undo hand-off' })).toHaveCount(0);
  await expect(page.locator('#linear-handoff-footer')).toContainText('Read-only');
  await captureSender(page, 'picked-up');
  const returnNote = card.locator('.lh-return');
  await expect(returnNote.locator('div')).toHaveText(
    'If HB-418 returns later: undo is no longer available here. Pick up the newer transfer from your harbor-billing board to continue.',
  );
  await expect(returnNote.locator('.lh-access')).toHaveText(
    'Anyone who already has the file link may still be able to access the uploaded copy.',
  );
  for (const name of ['Open HB-418 in Linear', 'Download copy']) {
    const action = card.getByRole('link', { name });
    await expect(action).toBeInViewport({ ratio: 1 });
    await action.click({ trial: true });
  }
  expect(posts).toEqual([{ thread: id, action: 'preview' }, { thread: id, action: 'preview' },
    { thread: id, action: 'approve', preview_id: 'synthetic-preview-id' }]);
});

test('Linear sender can dismiss, reopen, and take back an offer', async ({ page }) => {
  const id = await thread(page);
  let state = 'busy';
  const transitions = { dismiss: 'dismissed', reopen: 'busy', take_back: 'none' };
  const posts = [];
  await page.route(senderPath, route => {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      posts.push(body);
      state = transitions[body.action];
    }
    return route.fulfill({ json: { ...senderDestination, state, reason: 'The lead is still working.' } });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  const card = page.locator('#linear-handoff');
  await card.getByRole('button', { name: 'Not now' }).click();
  await expect(card).toBeHidden();
  await expect(page.locator('#head-menu-toggle')).toBeFocused();
  await page.locator('#head-menu-toggle').click();
  await page.getByRole('button', { name: 'Reopen Linear handoff' }).click();
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: 'Take it back' }).click();
  await expect(card).toBeHidden();
  expect(posts).toEqual(['dismiss', 'reopen', 'take_back'].map(action => ({ thread: id, action })));
});

test('Linear sender can only approve the destination and file bound to the preview', async ({ page }) => {
  const id = await thread(page);
  const bound = {
    issue: { identifier: 'HB-419', title: 'Reconcile delivery attempts', url: 'https://linear.example/platform/issue/HB-419' },
    workspace: { name: 'Platform Engineering' }, assignee: { name: 'Morgan Chen' },
    filename: 'Bound-export_HB-419.json',
  };
  const posts = [];
  let status = { ...senderDestination, state: 'ready' };
  await page.route(senderPath, route => {
    if (route.request().method() === 'GET') return route.fulfill({ json: status });
    const body = route.request().postDataJSON();
    posts.push(body);
    if (posts.length === 1) return route.fulfill({ json: senderPreview(id, 'incomplete-preview') });
    if (body.action === 'preview') return route.fulfill({ json: { ...senderPreview(id, 'bound-preview', { lessons: [] }), ...bound } });
    status = { ...bound, state: 'shared' };
    return route.fulfill({ json: status });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  const card = page.locator('#linear-handoff');
  await expect(card).toContainText('Share this thread with Priya Nair?');
  await card.getByRole('button', { name: 'Review & share…' }).click();
  await expect(card.getByRole('alert')).toContainText('missing its destination');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Approve & attach/ })).toHaveCount(0);
  await card.getByRole('button', { name: 'Retry review' }).click();

  const dialog = page.getByRole('dialog', { name: 'Attach handoff to HB-419' });
  await expect(dialog).toContainText(bound.workspace.name);
  await expect(dialog).toContainText(bound.assignee.name);
  await expect(dialog.getByRole('link', { name: 'HB-419 · Reconcile delivery attempts' })).toHaveAttribute('href', bound.issue.url);
  await expect(dialog).not.toContainText(senderDestination.assignee.name);
  await expect(dialog).toContainText(bound.filename);
  await expect(dialog.getByText(/^Plus /)).toHaveCount(0);
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download JSON' }).click();
  expect((await download).suggestedFilename()).toBe(bound.filename);
  await dialog.getByRole('button', { name: 'Approve & attach to HB-419' }).click();
  await expect(card).toContainText(bound.filename);
  expect(posts).toEqual([{ thread: id, action: 'preview' }, { thread: id, action: 'preview' },
    { thread: id, action: 'approve', preview_id: 'bound-preview' }]);
});
