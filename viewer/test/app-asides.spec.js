'use strict';
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');

const latestChat = (id) => (url) => isChatPoll(url, id);
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); });

test('selection, aside links, rebuilding and finishing', async ({ page }) => {
  try {
    const made = await ctx.make({ cli: 'claude' });
    const now = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['human', 'Hello', now], ['assistant', 'First **important words** here.', now], ['assistant', 'Second message.', now], ['human', 'I agree (from aside 1 on: "important words")', now]]);
    await ctx.patch(made.id, t => { t.cards.push({ id: 'q1', kind: 'question', question: 'Which option?', options: [], at: now, answered: false }); });
    let aside = null, posted, closed, rebuild = false, answered = false, archived = false;
    await page.route(latestChat(), async route => { const { response, json } = await fetchUnconditionalChat(route); json.asides = aside ? [aside] : []; json.thread.archived = archived; if (answered) json.cards.find(c => c.id === 'q1').answered = true; if (rebuild) json.items.push({ type: 'human', text: 'New message', at: now }); await fulfillChatJson(route, response, json); });
    await page.route('**/api/threads/*/asides**', async route => {
      const req = route.request(); const url = new URL(req.url());
      if (req.method() === 'POST' && url.pathname.endsWith('/asides')) { posted = req.postDataJSON(); aside = { id: 'a1', number: 1, anchor: { message_id: posted.message_id, start: posted.start, end: posted.end, quote: posted.quote }, created_at: now, status: 'open', slot: 'standard', cli_id: 'cli', history: [], turn: null, failed: null, heavy_usable: false }; await route.fulfill({ status: 201, json: aside }); }
      else if (url.pathname.endsWith('/close')) { closed = req.postDataJSON(); aside.status = 'closed'; aside.outcome = closed.outcome; await route.fulfill({ json: { ok: true } }); }
      else await route.fulfill({ json: aside });
    });
    await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const bubbles = page.locator('.bubble.assistant[data-message-id]'); await expect(bubbles).toHaveCount(2);
    await page.evaluate(() => { const bs = document.querySelectorAll('.bubble.assistant'); const r = document.createRange(); r.setStart(bs[0].querySelector('p').firstChild, 0); r.setEnd(bs[1].querySelector('p').firstChild, 3); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); });
    await expect(page.locator('.aside-selection')).toBeHidden();
    await page.evaluate(() => { const b = document.querySelector('.bubble.assistant'); const node = b.querySelector('strong').firstChild; const r = document.createRange(); r.selectNodeContents(node); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); });
    await expect(page.locator('.aside-selection')).toBeVisible(); await page.getByRole('button', { name: 'Ask about this', exact: true }).click();
    await expect.poll(() => posted).toEqual({ message_id: await bubbles.first().getAttribute('data-message-id'), start: 6, end: 21, quote: 'important words', action: 'ask' });
    await expect(page.getByLabel('Ask more about this')).toBeFocused();
    aside.history.push({ kind: 'ask', text: 'why', reply: 'answer' });
    await expect(page.locator('#aside-panel')).toContainText('answer', { timeout: 7000 }); await expect(page.getByLabel('Ask more about this')).toBeFocused();
    await expect(page.getByRole('button', { name: 'Think harder' })).toBeDisabled();
    await expect(page.locator('#aside-panel')).toContainText('important words'); await expect(page.locator('#aside-panel')).toContainText('Waiting on: Which option?');
    answered = true; await expect(page.locator('#aside-panel')).not.toContainText('Waiting on: Which option?', { timeout: 7000 });
    await expect(page.locator('#aside-panel .aside-wait')).toHaveText(/Nothing is waiting on you|The lead is working/);
    answered = false; await expect(page.locator('#aside-panel')).toContainText('Waiting on: Which option?', { timeout: 7000 });
    archived = true;
    await expect(page.getByLabel('Ask more about this')).toBeDisabled({ timeout: 7000 });
    await expect(page.locator('#aside-panel').getByRole('button', { name: 'Send', exact: true })).toBeDisabled();
    archived = false; await expect(page.getByLabel('Ask more about this')).toBeEnabled({ timeout: 7000 });
    await page.getByRole('button', { name: 'Close aside' }).click(); rebuild = true;
    await expect(page.locator('.aside-mark')).toHaveText('important words', { timeout: 7000 }); await page.locator('.aside-mark').click(); await expect(page.locator('#aside-panel')).toBeVisible();
    await page.getByRole('button', { name: 'Done, back to your question' }).click(); await expect.poll(() => closed).toEqual({ outcome: 'done' });
    await page.setViewportSize({ width: 390, height: 844 }); await page.locator('.aside-handoff').click(); await expect(page.locator('#aside-panel')).toBeVisible(); await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
    const box = await page.locator('.col-side').boundingBox(); expect(box.width).toBe(390); expect(box.height).toBe(844);
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('archiving makes all aside controls read-only and hides creation controls', async ({ page }) => {
  try {
    const made = await ctx.make({ cli: 'claude' });
    const now = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['human', 'Hello', now], ['assistant', 'Words to discuss.', now]]);
    let archived = false;
    const aside = { id: 'a1', number: 1, anchor: { message_id: '', start: 0, end: 5, quote: 'Words' }, created_at: now, status: 'open', slot: 'standard', cli_id: 'cli', heavy_usable: true, history: [{ kind: 'ask', text: 'why', reply: 'answer' }], turn: null, failed: null };
    await page.route(latestChat(), async route => {
      const { response, json } = await fetchUnconditionalChat(route);
      aside.anchor.message_id = json.items.find(item => item.role === 'assistant' || item.type === 'assistant')?.message_id || aside.anchor.message_id;
      json.asides = [aside]; json.thread.archived = archived; await fulfillChatJson(route, response, json);
    });
    await page.route('**/api/threads/*/asides**', async route => {
      if (route.request().url().endsWith('/summary')) aside.history.push({ kind: 'control', reply: 'Changed answer' });
      await route.fulfill({ json: aside });
    });
    await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: /1 asides/ }).click();
    await page.getByRole('button', { name: /Aside 1 ·/ }).click();
    const panel = page.locator('#aside-panel');
    for (const name of ['Think harder', 'Done, back to the thread', 'This changes my answer']) await expect(panel.getByRole('button', { name })).toBeEnabled();
    await panel.getByRole('button', { name: 'This changes my answer' }).click();
    await expect(panel.getByLabel('Your changed answer')).toHaveValue('Changed answer');
    archived = true;
    await expect(panel.getByLabel('Ask more about this')).toBeDisabled({ timeout: 7000 });
    await expect(panel.locator('.aside-form button')).toBeDisabled();
    await expect(panel.getByLabel('Your changed answer')).toBeDisabled();
    await expect(panel.locator('.aside-draft').getByRole('button', { name: 'Send' })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    for (const name of ['Think harder', 'Done, back to the thread', 'This changes my answer']) await expect(panel.getByRole('button', { name })).toBeDisabled();
    await expect(panel.getByRole('button', { name: 'Close aside' })).toBeEnabled();
    aside.failed = 'Failed';
    await expect(panel.getByRole('button', { name: 'Retry' })).toBeDisabled({ timeout: 7000 });
    await page.evaluate(() => { const node = document.querySelector('.bubble.assistant p').firstChild; const range = document.createRange(); range.selectNodeContents(node); const selection = getSelection(); selection.removeAllRanges(); selection.addRange(range); document.dispatchEvent(new Event('selectionchange')); });
    await expect(page.locator('.aside-selection')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Ask about this message' })).toHaveCount(0);
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('a selection in the chat survives a card update and the chat catches up once it clears', async ({ page }) => {
  try {
    const made = await ctx.make({ cli: 'claude' });
    const now = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['human', 'Hello', now], ['assistant', 'Some words to select.', now]]);
    await ctx.post(made.id, { kind: 'progress', stage: 'review', pass: 1, phase: 'checking', machines: [], choice_waiting: false });
    await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#chat .card-progress')).toContainText('reviewers reading');
    await page.evaluate(() => { const node = document.querySelector('.bubble.assistant p').firstChild; const r = document.createRange(); r.selectNodeContents(node); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); });
    await expect(page.locator('.aside-selection')).toBeVisible();
    await ctx.post(made.id, { kind: 'progress', stage: 'review', pass: 1, phase: 'clean', machines: [], choice_waiting: false });
    await expect(page.locator('#pinned .card-progress')).toContainText('passed');
    expect(await page.evaluate(() => getSelection().toString())).toBe('Some words to select.');
    await expect(page.locator('#chat .card-progress')).toContainText('reviewers reading');
    await page.evaluate(() => getSelection().removeAllRanges());
    await expect(page.locator('#chat .card-progress')).toContainText('passed');
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('one copy of a pinned card holds its ids when the pins fold or open with chat text selected', async ({ page }) => {
  try {
    const made = await ctx.make({ cli: 'claude' });
    const now = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['human', 'Hello', now], ['assistant', 'Some words to select.', now]]);
    const ap = await ctx.post(made.id, { kind: 'approval', ready: { ok: true, missing: [] }, objections: [] });
    await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#chat .card-approval')).toHaveCount(1);
    const targets = () => page.evaluate((id) => [document.querySelectorAll('#card-' + CSS.escape(id)).length, document.querySelectorAll('#start-building').length], ap.id);
    expect(await targets()).toEqual([1, 1]);
    await page.evaluate(() => { const node = document.querySelector('.bubble.assistant p').firstChild; const r = document.createRange(); r.selectNodeContents(node); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
    await page.evaluate(() => document.querySelector('#pinned .pin-toggle').click());
    await expect(page.locator('#pinned .card-approval')).toHaveCount(0);
    expect(await page.evaluate(() => getSelection().toString())).toBe('Some words to select.');
    expect(await targets()).toEqual([1, 1]);
    await expect(page.locator(`#chat #card-${ap.id}`)).toHaveCount(1);
    await page.evaluate(() => document.querySelector('#pinned .pin-toggle').click());
    await expect(page.locator('#pinned .card-approval')).toHaveCount(1);
    expect(await targets()).toEqual([1, 1]);
    await expect(page.locator(`#pinned #card-${ap.id}`)).toHaveCount(1);
  } finally { await page.evaluate(() => { try { localStorage.removeItem('wheelchair.pinsFolded'); } catch (e) {} }).catch(() => {}); await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('opening an aside loads and marks its quote outside the recent window', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const entries = Array.from({ length: 65 }, (_, n) => {
    const at = new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString();
    return [['human', 'Prompt ' + n, at], ['assistant', n === 0 ? 'Earlier quoted words' : 'Later reply ' + n, at]];
  }).flat();
  await ctx.timedTranscript(made.id, entries);
  const id = made.sessions[0].name + '#1';
  await ctx.patch(made.id, (t) => {
    t.asides.push({
      id: 'historic-aside', number: 1, anchor: { message_id: id, start: 8, end: 20, quote: 'quoted words' },
      status: 'closed', outcome: 'done', action: 'ask', created_at: entries[0][2], history: [],
    });
  });
  await signIn(page, ctx);
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
  const message = page.locator('[data-message-id="' + id + '"]');
  await expect(message).toHaveCount(0);
  await expect(page.locator('#chat')).toContainText('Later reply 64');
  await page.getByRole('button', { name: /1 asides/ }).click();
  await page.getByRole('button', { name: /Aside 1 · quoted words/ }).click();
  await expect(page.locator('#aside-panel blockquote')).toHaveText('quoted words');
  await expect(message.locator('.aside-mark')).toHaveText('quoted words');
  await expect(page.locator('#chat')).not.toContainText('Later reply 64');
  await expect(page.getByRole('button', { name: 'Jump to the latest message' })).toBeVisible();
});

test('unresolved aside retry requires a model group and preserves the composer', async ({ page }) => {
  try {
    const made = await ctx.make({ cli: 'claude' });
    const now = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['assistant', 'Words', now]]);
    const aside = { id: 'a1', number: 1, provider: 'gemini', anchor: { quote: 'Words' }, created_at: now, status: 'open', slot: 'standard', cli_id: 'cli', history: [], turn: null, failed: 'Choose an Antigravity model group to retry', needs_pool_choice: true };
    let retry;
    await page.route(latestChat(), async route => { const { response, json } = await fetchUnconditionalChat(route); json.asides = [aside]; await fulfillChatJson(route, response, json); });
    await page.route('**/api/threads/*/asides**', async route => { if (route.request().url().endsWith('/retry')) retry = route.request().postDataJSON(); await route.fulfill({ json: aside }); });
    await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: /1 asides/ }).click(); await page.getByRole('button', { name: /Aside 1/ }).click();
    const panel = page.locator('#aside-panel'); await panel.getByLabel('Ask more about this').fill('keep this');
    await expect(panel.getByRole('button', { name: 'Retry' })).toBeDisabled();
    await panel.getByLabel('Antigravity model group').selectOption('third-party');
    await expect(panel.getByRole('button', { name: 'Retry' })).toBeEnabled();
    if (process.env.WC_ASIDE_SCREENSHOT) await page.screenshot({ path: process.env.WC_ASIDE_SCREENSHOT });
    await panel.getByRole('button', { name: 'Retry' }).click();
    await expect.poll(() => retry).toEqual({ quota_pool: 'third-party' });
    await expect(panel.getByLabel('Ask more about this')).toHaveValue('keep this');
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});
