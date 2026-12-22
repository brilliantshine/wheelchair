'use strict';
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { installPollHook, triggerPolls } = require('./helpers/app-views-setup');

const latestChat = (id) => (url) => isChatPoll(url, id);
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); });

const fs = require('node:fs/promises');
const path = require('node:path');
const { api, card } = require('./helpers/app');

const setAssistant = (page, ctx, value) => api(ctx, '/settings/preferences', { method: 'PUT', body: { assistant: value } });
const status = async (ctx) => (await api(ctx, '/assistant')).body;
async function assistantId(page, ctx) {
  const body = await status(ctx);
  return body.on ? body.thread : null;
}

for (const [name, size] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
  test(`Threads list: the assistant row is first when on, absent when off (${name})`, async ({ page }) => {
    await ctx.make({ cli: 'claude', title: 'Usage page' });
    await signIn(page, ctx);
    await page.setViewportSize(size);
    await page.goto(`${ctx.server.url}/app/threads`);
    await expect(page.locator('#list li.row')).toHaveCount(1);
    await expect(page.locator('.assistant-row')).toHaveCount(0);

    expect((await setAssistant(page, ctx, 'on')).status).toBe(200);
    const id = await assistantId(page, ctx);
    expect(id).toBeTruthy();
    await ctx.patch(id, (t) => { t.user_at = '2000-01-01T00:00:00.000Z'; });
    await page.goto(`${ctx.server.url}/app/threads`);
    const first = page.locator('#list > li').first();
    await expect(first).toHaveClass(/assistant-row/);
    await expect(first.locator('a.title')).toHaveText('Personal assistant');
    await expect(first.locator('a.title')).toHaveAttribute('href', `/wheelchair/app/thread?id=${id}`);
    await expect(first.getByRole('button')).toHaveCount(0);
    await expect(first).not.toContainText('Archive');
    await expect(page.locator('#list > li.group-label').first()).toBeVisible();
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/threads-${name}.png` });

    await setAssistant(page, ctx, 'off');
    await page.goto(`${ctx.server.url}/app/threads`);
    await expect(page.locator('#list li.row')).toHaveCount(1);
    await expect(page.locator('.assistant-row')).toHaveCount(0);
  });
}

test('assistant thread page: no project controls, labels, seen marker', async ({ page }) => {
  try {
    await setAssistant(page, ctx, 'on');
    await signIn(page, ctx);
    await setAssistant(page, ctx, 'on');
    const id = await assistantId(page, ctx);
    const at = '2026-03-04T05:06:07.000Z';
    const cardAt = '2026-03-04T05:07:07.000Z';
    await page.route(latestChat(), async (route) => {
      const { response, json } = await fetchUnconditionalChat(route);
      json.items = [{ type: 'human', text: 'start a thread', at, by: 'assistant' }, { type: 'human', text: 'plain note', at: '2026-03-04T05:00:00.000Z' }, { type: 'assistant', text: 'Done.', at: '2026-03-04T05:06:00.000Z', id: 'm1' }];
      json.cards = [{ id: 'q1', kind: 'question', question: 'Which?', options: [], at: cardAt, answered: true, answered_by: 'assistant' }];
      await fulfillChatJson(route, response, json);
    });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
    await expect(page.locator('#head h1')).toHaveText('Personal assistant');
    await expect(page.locator('.bubble.human', { hasText: 'start a thread' }).locator('.by-assistant')).toHaveText('From your assistant');
    await expect(page.locator('.by-assistant')).toHaveCount(1);
    await expect(page.locator('.answered-tag')).toContainText('by your assistant');
    for (const name of ['Archive', 'Export', 'Agents']) await expect(page.locator('#head').getByText(name, { exact: true })).toHaveCount(0);
    await expect(page.locator('#head .badge')).toHaveCount(0);
    await expect(page.locator('#head .meta')).toHaveText('Across your projects');
    await expect(page.locator('#copy')).toBeHidden();
    expect(await page.evaluate((key) => localStorage.getItem(key), 'wc-seen:' + id)).toBe(cardAt);
    await expect(page.locator('#attach')).toBeHidden();
    await expect(page.locator('.col-side')).toBeHidden();
    await expect(page.locator('#head').getByText('Open in terminal')).toHaveCount(0);
    await expect(page.locator('#msg')).toHaveAccessibleName('Message the assistant');
    if (process.env.SHOT_DIR) {
      await page.screenshot({ path: `${process.env.SHOT_DIR}/thread-desktop.png` });
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: `${process.env.SHOT_DIR}/thread-phone.png` });
    }
    await page.goto(`${ctx.server.url}/app/threads`);
    await expect(page.locator('.wc-asst-float')).toBeVisible();
    await expect(page.locator('.wc-asst-unread')).toBeHidden();
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('an ordinary thread shows archived_by, and no assistant label without by', async ({ page }) => {
  try {
    const made = await ctx.make({ cli: 'claude' });
    await page.route(latestChat(), async (route) => {
      const { response, json } = await fetchUnconditionalChat(route);
      json.thread.archived = true; json.thread.archived_by = 'assistant';
      json.items = [{ type: 'human', text: 'by you', at: '2026-03-04T05:00:00.000Z' }];
      await fulfillChatJson(route, response, json);
    });
    await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#head')).toContainText('Archived by your assistant');
    await expect(page.locator('.by-assistant')).toHaveCount(0);
    await page.locator('#head-menu-toggle').click();
    await expect(page.locator('#head').getByText('Agents', { exact: true })).toBeVisible();
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('Settings control turns the assistant on and off', async ({ page }) => {
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/settings#leads`);
  const row = page.locator('#assistant-setting');
  await expect(row).toContainText('An assistant that sees all your threads and acts on what you tell it.');
  await expect(row.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await row.getByRole('radio', { name: 'On' }).click();
  await expect(row.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  expect((await status(ctx)).on).toBe(true);
  await row.getByRole('radio', { name: 'Off' }).click();
  await expect(row.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  expect((await status(ctx)).on).toBe(false);
});

async function seedAssistant(ctx, id, lines) {
  const file = path.join(ctx.state, 'threads', `${id}.json`);
  const t = JSON.parse(await fs.readFile(file, 'utf8'));
  const log = path.join(ctx.state, `${id}.jsonl`);
  const rows = [{ type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: '[wc:role] x' } }];
  for (const [type, text, timestamp] of lines) {
    rows.push(type === 'human'
      ? { timestamp, type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: text } }
      : { timestamp, type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });
  }
  await fs.writeFile(log, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  await ctx.patch(id, (x) => { x.sessions[0].transcript_path = log; x.sessions[0].cli = 'claude'; });
  return t.sessions[0];
}

test('Threads list: assistant row counts its open question, shows the first reply line, fetches the preview once', async ({ page }) => {
  try {
    await ctx.make({ cli: 'claude', title: 'Usage page' });
    await setAssistant(page, ctx, 'on');
    const id = await assistantId(page, ctx);
    const session = await seedAssistant(ctx, id, [
      ['human', 'what is going on?', '2026-03-04T05:00:00.000Z'],
      ['assistant', 'old reply', '2026-03-04T05:01:00.000Z'],
      ['human', 'and now?', '2026-03-04T05:02:00.000Z'],
      ['assistant', '\n## **Waiting** on [snake_case](https://example.com) and #12 long long long long long long long long long long long long long long long long long long long long long long long long long \nsecond line', '2026-03-04T05:03:00.000Z'],
    ]);
    const made = await card(ctx, id, session.name, { kind: 'question', fits: 'x', question: 'Which thread?', why: 'y', options: [{ id: 'a', label: 'A', consequence: 'c' }, { id: 'b', label: 'B', consequence: 'd' }], leaning: 'a' });
    expect(made.status, JSON.stringify(made.body)).toBe(202);
    // The pop-up also reads this chat, so count only the fetches that threads.js itself makes.
    await installPollHook(page);
    await page.addInitScript(() => {
      const real = window.fetch; window.__previewFetches = 0;
      window.fetch = function (url, ...rest) {
        if (String(url).endsWith('/chat') && /threads\.js/.test(new Error().stack || '')) window.__previewFetches += 1;
        return real.call(this, url, ...rest);
      };
    });
    await signIn(page, ctx);
    await page.goto(`${ctx.server.url}/app/threads`);
    const row = page.locator('.assistant-row');
    await expect(row.locator('.badge.warn')).toHaveText('1 needs you');
    await expect(row.locator('.assistant-preview')).toContainText('Waiting on snake_case and #12');
    expect(await row.locator('.assistant-preview').evaluate((el) => { const s = getComputedStyle(el); return s.whiteSpace === 'nowrap' && s.textOverflow === 'ellipsis' && el.scrollWidth > el.clientWidth; })).toBe(true);
    // The cached list paints with the cached preview on the next load.
    await page.route(latestChat(), (route) => route.abort());
    await page.reload();
    await expect(row.locator('.assistant-preview')).toContainText('Waiting on snake_case and #12');
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await page.reload();
    await expect(row.locator('.assistant-preview')).toContainText('Waiting on snake_case and #12');
    await triggerPolls(page);
    await triggerPolls(page);
    expect(await page.evaluate(() => window.__previewFetches)).toBe(1);
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});

test('assistant and lead composers keep their labels without a plan hint', async ({ page }) => {
  const other = await ctx.make({ cli: 'claude', title: 'Usage page' });
  await setAssistant(page, ctx, 'on');
  const id = await assistantId(page, ctx);
  await seedAssistant(ctx, id, [['human', 'hi', '2026-03-04T05:00:00.000Z'], ['assistant', 'Hello.', '2026-03-04T05:01:00.000Z']]);
  await signIn(page, ctx);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#msg')).toHaveAttribute('placeholder', 'Message the assistant');
  await expect(page.locator('#composer .hint')).toBeHidden();
  await page.goto(`${ctx.server.url}/app/thread?id=${other.id}`);
  await expect(page.locator('#msg')).toHaveAttribute('placeholder', 'Message the lead');
  await expect(page.locator('#composer .hint')).toHaveCount(0);
  await expect(page.locator('#attach')).toBeVisible();
  await expect(page.locator('.col-side')).toBeVisible();
  await page.locator('#head-menu-toggle').click();
  await expect(page.locator('#head').getByText('Open in terminal')).toBeVisible();
  await expect(page.locator('#msg')).toHaveAccessibleName('Message the lead');
});


test('queued assistant card presses render from server queue, survive reload, transition to delivered, or clear on removal', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], { transcript_path: file, cli: 'claude', ready: true, turn_ended: false, queue: [] });
    t.queues = { [t.sessions[0].name]: [] };
  });
  await signIn(page, ctx);
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
  await expect(page.locator('#chat .pending')).toHaveCount(0);

  // First refresh after queue entries arrive: ordinary user message at head, duplicate assistant card presses,
  // and an unrelated user card press that must remain hidden.
  const baseAt = Date.now();
  const entries = [
    { id: 'q-user', text: 'ordinary user note', source: 'user', at: new Date(baseAt).toISOString() },
    { id: 'q-asst-1', text: '[wc:assistant] [card c1] picked: Option B', source: 'card', at: new Date(baseAt + 1).toISOString() },
    { id: 'q-other-card', text: '[card c2] picked: Option A', source: 'card', at: new Date(baseAt + 2).toISOString() },
    { id: 'q-asst-2', text: '[wc:assistant] [card c1] picked: Option B', source: 'card', at: new Date(baseAt + 3).toISOString() },
  ];
  await ctx.patch(made.id, (t) => {
    t.sessions[0].queue = entries.slice();
    t.queues = { [t.sessions[0].name]: entries.slice() };
  });

  const pending = page.locator('#chat .pending');
  await expect(pending).toHaveCount(3);
  await expect(pending.nth(0)).toContainText('ordinary user note');
  await expect(pending.nth(0).locator('.send-now')).toBeVisible();
  await expect(pending.nth(0).locator('.take-back')).toBeVisible();
  await expect(pending.nth(1)).toContainText('From your assistant');
  await expect(pending.nth(1)).toContainText('Your assistant: Picked Option B');
  await expect(pending.nth(1).locator('.send-now')).toHaveCount(0);
  await expect(pending.nth(1).locator('.take-back')).toHaveCount(0);
  await expect(pending.nth(2)).toContainText('From your assistant');
  await expect(pending.nth(2)).toContainText('Your assistant: Picked Option B');
  await expect(pending.nth(2).locator('.send-now')).toHaveCount(0);
  await expect(pending.nth(2).locator('.take-back')).toHaveCount(0);
  await expect(page.locator('#chat')).not.toContainText('Option A');
  await expect(page.locator('#chat')).not.toContainText('[wc:assistant]');

  // Reload preserves queue order and controls, still hiding the unrelated card.
  await page.reload();
  await expect(pending).toHaveCount(3);
  await expect(pending.nth(0)).toContainText('ordinary user note');
  await expect(pending.nth(1)).toContainText('Your assistant: Picked Option B');
  await expect(pending.nth(2)).toContainText('Your assistant: Picked Option B');
  await expect(page.locator('#chat')).not.toContainText('Option A');

  // Delivered transition: first assistant card press moves from queue to transcript; second stays pending.
  await fs.appendFile(file, JSON.stringify({
    type: 'user',
    timestamp: new Date(baseAt + 10).toISOString(),
    origin: { kind: 'human' },
    message: { role: 'user', content: '[wc:assistant] [card c1] picked: Option B' },
  }) + '\n');
  await ctx.patch(made.id, (t) => {
    const rest = [entries[0], entries[2], entries[3]];
    t.sessions[0].queue = rest;
    t.queues = { [t.sessions[0].name]: rest };
  });
  await expect(pending).toHaveCount(2);
  const deliveredCard = page.locator('#chat .bubble.human.card:not(.pending)');
  await expect(deliveredCard).toHaveCount(1);
  await expect(deliveredCard).toContainText('From your assistant');
  await expect(deliveredCard).toContainText('Your assistant: Picked Option B');
  await expect(pending.nth(1)).toContainText('Your assistant: Picked Option B');

  // Removal without delivery: second assistant card press disappears without adding a delivered bubble.
  await ctx.patch(made.id, (t) => {
    const rest = [entries[0], entries[2]];
    t.sessions[0].queue = rest;
    t.queues = { [t.sessions[0].name]: rest };
  });
  await expect(pending).toHaveCount(1);
  await expect(deliveredCard).toHaveCount(1);

  // Ordinary message retains Send now and reconciles cleanly when delivered.
  ctx.enrollForSendNow(made.sessions[0]);
  await pending.first().locator('.send-now').click();
  await fs.appendFile(file, JSON.stringify({
    type: 'user', uuid: 'input-1',
    timestamp: new Date(baseAt + 20).toISOString(),
    origin: { kind: 'human' },
    message: { role: 'user', content: 'ordinary user note' },
  }) + '\n');
  await expect(pending).toHaveCount(0);
  await expect(page.locator('#chat .human')).toHaveCount(2);
});

test('assistant with no sessions offers restart', async ({ page }) => {
  await setAssistant(page, ctx, 'on');
  const id = await assistantId(page, ctx);
  await ctx.patch(id, (t) => { t.sessions = []; });
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.getByRole('button', { name: 'Restart lead' })).toBeVisible();
});

test('answered Check card attributes the assistant', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, (t) => { t.cards.push({ id: 'check-assistant', kind: 'check', update: 'Check this', steps: [], answered: true, answered_by: 'assistant', at: '2030-01-01T00:00:00.000Z' }); });
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card', { hasText: 'Check this' })).toContainText('by your assistant');
});

test('failed assistant start shows saved On and allows turning Off', async ({ page }) => {
  await api(ctx, '/settings/balancing', { method: 'PUT', body: { lead_order: ['gpt'] } });
  ctx.machine.preflightOk = false;
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/settings#leads`);
  const row = page.locator('#assistant-setting');
  await expect(row.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await row.getByRole('radio', { name: 'On' }).click();
  await expect(row.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  await expect(row.locator('.inline-err')).not.toBeEmpty();
  const request = page.waitForRequest(r => r.method() === 'PUT' && r.url().endsWith('/settings/preferences') && r.postDataJSON().assistant === 'off');
  await row.getByRole('radio', { name: 'Off' }).click();
  await request;
  await expect(row.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  expect((await status(ctx)).on).toBe(false);
});

test('assistant alone suppresses the empty threads message', async ({ page }) => {
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.getByText('No threads yet.')).toBeVisible();
  await setAssistant(page, ctx, 'on');
  await page.reload();
  await expect(page.locator('.assistant-row')).toBeVisible();
  await expect(page.getByText('No threads yet.')).toBeHidden();
});

test('personal assistant thread geometry: 58px composer, >=44px phone controls, multiline growth, desktop 820/772 conversation and 14px gap', { tag: '@firefox' }, async ({ page }) => {
  await setAssistant(page, ctx, 'on');
  const id = await assistantId(page, ctx);
  await seedAssistant(ctx, id, [
    ['human', 'where do things stand?', '2026-03-04T05:00:00.000Z'],
    ['assistant', 'Here is where things stand.', '2026-03-04T05:01:00.000Z'],
  ]);
  await signIn(page, ctx);

  // Desktop 1280 x 800
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('body')).toHaveClass(/personal-assistant-thread/);
  await expect(page.locator('.col-edge-list')).toBeHidden();
  await expect(page.locator('#list-collapse')).toBeHidden();
  const desktopBox = await page.locator('.composer-box').boundingBox();
  expect(Math.abs(desktopBox.height - 58)).toBeLessThanOrEqual(1);
  const chatMetrics = await page.evaluate(() => {
    const wrap = document.querySelector('.chat-wrap');
    const chat = document.querySelector('#chat');
    const wcs = getComputedStyle(wrap);
    const ccs = getComputedStyle(chat);
    const outer = wrap.getBoundingClientRect().width;
    const inner = outer - parseFloat(wcs.paddingLeft) - parseFloat(wcs.paddingRight);
    return { maxWidth: parseFloat(wcs.maxWidth), outer, inner, gap: parseFloat(ccs.rowGap || ccs.gap) };
  });
  expect(chatMetrics.maxWidth).toBe(820);
  expect(chatMetrics.outer).toBeLessThanOrEqual(820.5);
  expect(chatMetrics.inner).toBeLessThanOrEqual(772.5);
  expect(chatMetrics.gap).toBe(14);

  // Multiline growth on desktop and reset when cleared
  await page.locator('#msg').fill('line 1\nline 2\nline 3');
  const grownDesktop = await page.locator('.composer-box').boundingBox();
  expect(grownDesktop.height).toBeGreaterThan(desktopBox.height + 10);
  await page.locator('#msg').fill('');
  expect(Math.abs((await page.locator('.composer-box').boundingBox()).height - 58)).toBeLessThanOrEqual(1);

  // Phone 390 x 844
  await page.setViewportSize({ width: 390, height: 844 });
  const phoneBox = await page.locator('.composer-box').boundingBox();
  expect(Math.abs(phoneBox.height - 58)).toBeLessThanOrEqual(1);
  const msgBox = await page.locator('#msg').boundingBox();
  const sendBox = await page.locator('#send').boundingBox();
  expect(msgBox.height).toBeGreaterThanOrEqual(44);
  expect(sendBox.height).toBeGreaterThanOrEqual(44);

  // Multiline growth on phone and reset when cleared
  await page.locator('#msg').fill('line 1\nline 2\nline 3');
  const grownPhone = await page.locator('.composer-box').boundingBox();
  expect(grownPhone.height).toBeGreaterThan(phoneBox.height + 10);
  await page.locator('#msg').fill('');
  expect(Math.abs((await page.locator('.composer-box').boundingBox()).height - 58)).toBeLessThanOrEqual(1);
});

test('regular and project-lead threads keep shared 868px/18px conversation geometry, list collapse control and attachment-error margin box', async ({ page }) => {
  await setAssistant(page, ctx, 'on');
  const assistantThreadId = await assistantId(page, ctx);
  const regular = await ctx.make({ cli: 'claude', title: 'Regular thread' });
  const lead = await ctx.make({ cli: 'claude', title: 'Project lead' });
  await signIn(page, ctx);
  await page.setViewportSize({ width: 1280, height: 800 });

  try {
    await page.route(latestChat(), async (route) => {
      const { response, json } = await fetchUnconditionalChat(route);
      if (json.thread.id === lead.id) json.thread.project_lead = true;
      await fulfillChatJson(route, response, json);
    });

    for (const [target, isLead] of [[regular, false], [lead, true]]) {
      await page.goto(`${ctx.server.url}/app/thread?id=${target.id}`);
      await expect(page.locator('body')).not.toHaveClass(/personal-assistant-thread/);
      if (isLead) await expect(page.locator('body')).toHaveClass(/assistant-thread/);
      else await expect(page.locator('body')).not.toHaveClass(/assistant-thread/);
      await expect(page.locator('.col-edge-list')).toBeAttached();
      const metrics = await page.evaluate(() => {
        const wcs = getComputedStyle(document.querySelector('.chat-wrap'));
        const ccs = getComputedStyle(document.querySelector('#chat'));
        return { maxWidth: parseFloat(wcs.maxWidth), gap: parseFloat(ccs.rowGap || ccs.gap) };
      });
      expect(metrics.maxWidth).toBe(868);
      expect(metrics.gap).toBe(18);
      // The personal-assistant-only rule must not hide the shared composer's attachment-error box (and its margin).
      const errorDisplay = await page.evaluate(() => getComputedStyle(document.querySelector('#attachment-error')).display);
      expect(errorDisplay).toBe('block');
      expect(await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('#attachment-error')).marginTop))).toBe(8);
    }
    await page.goto(`${ctx.server.url}/app/thread?id=${assistantThreadId}`);
    await expect(page.locator('body')).toHaveClass(/personal-assistant-thread/);
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('#attachment-error')).display)).toBe('none');
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
});

test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test('assistant notices reveal earlier unseen history and persist when visible', { tag: '@firefox' }, async ({ page }) => {
  await setAssistant(page, ctx, 'on'); await signIn(page, ctx);
  const id = await assistantId(page, ctx);
  const notice = { type: 'notice', id: 'notice-old', at: '2026-01-01T00:00:00.000Z', text: '<b>Done</b>', thread: 'wc-source-1', title: '<img>', project: 'Project' };
  const stoppedNotice = { type: 'notice', id: 'stopped-notice', at: '2026-03-01T00:00:00.000Z', text: 'Stopped update', thread: 'wc-source-1', title: 'Source', project: 'Project' };
  let publish = false, busy = false;
  await page.route(latestChat(id), async route => {
    const { response, json } = await fetchUnconditionalChat(route);
    json.thread.sessions = busy ? [{ role: 'lead', name: 'assistant-lead', live: true, ready: true, turn_ended: false, queue: [] }] : [];
    json.items = [...(publish ? [notice] : []), ...Array.from({ length: 60 }, (_, i) => ({ type: 'human', text: 'History ' + i, at: '2026-02-01T00:00:00.000Z' })), stoppedNotice];
    await fulfillChatJson(route, response, json);
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  await expect(page.locator('#chat')).toContainText('History 59');
  await expect(page.locator('#dead')).toBeVisible();
  await expect(page.locator('[data-notice-id="stopped-notice"]')).toContainText('Stopped update');
  busy = true; publish = true;
  await expect(page.locator('[data-notice-id="notice-old"]')).toHaveCount(1, { timeout: 10000 });
  await expect(page.locator('#working')).toBeVisible();
  expect(await page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).not.toContain(notice.id);
  await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.wc-asst-unread')).toBeVisible({ timeout: 15000 });
  await page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  const row = page.locator('[data-notice-id="notice-old"]');
  await expect(row).toBeInViewport();
  await expect(row).toContainText('<b>Done</b>'); await expect(row.locator('b, img')).toHaveCount(0);
  await expect(row.locator('a')).toHaveAttribute('href', '/wheelchair/app/thread?id=wc-source-1');
  await expect.poll(() => page.evaluate(key => localStorage.getItem(key), 'wc-seen-notices:' + id)).toContain('notice-old');
});

async function announceSourceNotices(source, notices) {
  await ctx.patch(source.id, (t) => { t._assistant_notices = notices; });
  await ctx.post(source.id, { kind: 'progress', stage: 'review', pass: 1, phase: 'checking', machines: [], choice_waiting: false });
}

test('compact assistant discovers an unseen notice after a seen page and applies a backdated replacement', { tag: '@firefox' }, async ({ page }) => {
  await setAssistant(page, ctx, 'on');
  await signIn(page, ctx);
  const id = await assistantId(page, ctx);
  const source = await ctx.make({ cli: 'claude', title: 'Notice source' });
  const originals = Array.from({ length: 51 }, (_, n) => ({
    type: 'notice', id: 'discovery-' + n, at: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
    text: n === 50 ? 'First unseen beyond the discovery page' : 'Already seen ' + n, title: 'Notice source',
  }));
  await announceSourceNotices(source, originals);
  await ctx.timedTranscript(id, Array.from({ length: 65 }, (_, n) => [
    'human', 'Recent assistant history ' + n, new Date(Date.UTC(2026, 1, 1) + n * 1000).toISOString(),
  ]));
  await page.evaluate(({ id, seen }) => localStorage.setItem('wc-seen-notices:' + id, JSON.stringify(seen)), { id, seen: originals.slice(0, 50).map((notice) => notice.id) });

  await page.goto(ctx.server.url + '/app/thread?id=' + id);
  await expect(page.locator('#chat')).toContainText('Recent assistant history 64');
  await expect(page.locator('[data-notice-id="discovery-0"]')).toHaveCount(0);
  const unseen = page.locator('[data-notice-id="discovery-50"]');
  await expect(unseen).toBeInViewport({ timeout: 10000 });
  await expect(unseen).toContainText('First unseen beyond the discovery page');
  await expect(unseen.locator('a')).toHaveAttribute('href', '/wheelchair/app/thread?id=' + source.id);

  await expect.poll(() => page.evaluate((key) => localStorage.getItem(key), 'wc-seen-notices:' + id)).toContain('discovery-50');
  await page.reload();
  await expect(page.locator('#chat')).toContainText('Recent assistant history 64');
  await page.getByRole('button', { name: 'Load older messages' }).click();
  await expect(unseen).toContainText('First unseen beyond the discovery page', { timeout: 10000 });
  await expect(unseen.locator('a')).toHaveAttribute('href', '/wheelchair/app/thread?id=' + source.id);

  await announceSourceNotices(source, [...originals.slice(0, 50), { ...originals[0], id: 'backdated-discovery', text: 'Late backdated notice', at: '2025-12-31T00:00:00.000Z' }]);
  await expect(page.locator('[data-notice-id="backdated-discovery"]')).toContainText('Late backdated notice', { timeout: 10000 });
  await expect(unseen).toHaveCount(0);
});

test('an assistant with only seen notices can load the earlier notice page', async ({ page }) => {
  await setAssistant(page, ctx, 'on');
  await signIn(page, ctx);
  const id = await assistantId(page, ctx);
  const source = await ctx.make({ cli: 'claude', title: 'Original source' });
  const notices = Array.from({ length: 55 }, (_, n) => ({
    type: 'notice', id: 'seen-history-' + n, at: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
    text: 'Seen history ' + n, title: 'Original source',
  }));
  await announceSourceNotices(source, notices);
  await page.evaluate(({ id, seen }) => localStorage.setItem('wc-seen-notices:' + id, JSON.stringify(seen)), { id, seen: notices.map((notice) => notice.id) });
  await page.goto(ctx.server.url + '/app/thread?id=' + id);
  await expect(page.locator('#chat [data-notice-id]')).toHaveCount(50, { timeout: 10000 });
  const first = page.locator('[data-notice-id="seen-history-0"]');
  await expect(first).toHaveCount(0);
  await page.getByRole('button', { name: 'Load older messages' }).click();
  await expect(page.locator('#chat [data-notice-id]')).toHaveCount(55);
  await expect(first.locator('a')).toHaveAttribute('href', '/wheelchair/app/thread?id=' + source.id);
});

test('a failed older notice request offers a retry and recovers the source link', async ({ page }) => {
  try {
    await setAssistant(page, ctx, 'on');
    await signIn(page, ctx);
    const id = await assistantId(page, ctx);
    const source = await ctx.make({ cli: 'claude', title: 'Retry source' });
    const notices = Array.from({ length: 55 }, (_, n) => ({
      type: 'notice', id: 'retry-notice-' + n, at: new Date(Date.UTC(2026, 0, 1) + n * 1000).toISOString(),
      text: 'Retry history ' + n, title: 'Retry source',
    }));
    await announceSourceNotices(source, notices);
    let requests = 0;
    await page.route((url) => {
      const cursor = url.searchParams.get('notice_page');
      return url.pathname.endsWith('/threads/' + id + '/chat') && cursor && cursor !== 'start';
    }, async (route) => {
      if (++requests === 1) return route.fulfill({ status: 503, json: { error: 'Notice history is temporarily unavailable' } });
      await route.continue();
    });
    await page.goto(ctx.server.url + '/app/thread?id=' + id);
    const missing = page.locator('[data-notice-id="retry-notice-54"]');
    await expect(page.locator('#chat [data-notice-id]')).toHaveCount(50);
    await expect(missing).toHaveCount(0);
    await page.getByRole('button', { name: 'Load older messages' }).click();
    const retry = page.getByRole('button', { name: 'Retry loading older messages' });
    await expect(retry).toHaveAttribute('title', 'Notice history is temporarily unavailable');
    await retry.click();
    await expect(missing.locator('a')).toHaveAttribute('href', '/wheelchair/app/thread?id=' + source.id);
    expect(requests).toBe(2);
  } finally { await page.unrouteAll({ behavior: 'ignoreErrors' }); }
});
