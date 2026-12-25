'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });
for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]]) {
  test(`${name}: search form, retry, focus and polling`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    const made = await ctx.make({ cli: 'claude' });
    const at = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['human', 'Can we make the examples easier to scan on a phone?', at], ['assistant', 'Yes. I’ll shorten the examples and use headings that make each step easy to find.', at], ['human', 'Keep the quick start near the top, too.', at], ['assistant', 'The quick start stays first. I’m checking the links and the mobile spacing now.', at]]);
    await ctx.patch(made.id, t => { t.cards.push({ id: 'search-row', kind: 'needs', title: 'A result', body: 'Result body', at, created_at: at, answered: true }); });
    let latest, calls = 0;
    await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`), async route => {
      const url = new URL(route.request().url());
      if (url.searchParams.has('search')) {
        calls++;
        if (calls === 1) return route.fulfill({ status: 503, json: {} });
        return route.fulfill({ json: { revision: latest.page.revision, import_identity: JSON.stringify(latest.thread.imported || null), has_more: false,
          hits: ['one', 'two'].map((key, i) => ({ key: i ? 'card:search-row' : 'card:search-row', author: i ? 'Morgan' : 'You', at, excerpt: { before: i ? 'The ' : 'Let’s keep the ', match: 'quick start', after: i ? ' should be the first section, followed by the full guide.' : ' short enough to read on a phone.', truncated_before: false, truncated_after: false } })) } });
      }
      const response = await route.fetch();
      if (!url.searchParams.has('row') && response.status() === 200) latest = await response.json();
      return route.fulfill({ response });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#card-search-row')).toBeVisible();
    if (name === 'phone') await page.locator('#head-menu-toggle').click();
    await page.getByRole('button', { name: /Search this thread/ }).click();
    const input = page.getByRole('searchbox', { name: 'Search this thread' });
    await input.fill('quick start'); await input.press('Enter');
    await expect(page.getByText('Could not search this thread.')).toBeVisible();
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(page.locator('.thread-search-result')).toHaveCount(2);
    await expect(page.locator('.thread-search-result mark')).toHaveText(['quick start', 'quick start']);
    if (process.env.SEARCH_CAPTURE_DIR && testInfo.project.name === 'chromium') await page.screenshot({ path: `${process.env.SEARCH_CAPTURE_DIR}/${name}.png` });
    await input.focus();
    const poll = page.waitForResponse(response => response.url().includes(`/threads/${made.id}/chat`) && !new URL(response.url()).searchParams.has('search'), { timeout: 10000 });
    await poll;
    await expect(input).toBeFocused();
    await expect(page.locator('.thread-search-result')).toHaveCount(2);
    await input.press('Escape');
    await expect(page.locator('#thread-search')).toBeHidden();
    await expect(page.locator(name === 'phone' ? '#head-menu-toggle' : '#thread-search-open')).toBeFocused();
  });
}

test('closing a completed or pending search clears its view and Enter searches again', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, [['human', 'Find this phrase', new Date().toISOString()]]);
  let hold = false, release, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`), async route => {
    const response = await route.fetch();
    if (new URL(route.request().url()).searchParams.has('search') && hold) { started(); await held; }
    return route.fulfill({ response });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const input = page.locator('#thread-search-query'), status = page.locator('#thread-search-status');
  await page.locator('#thread-search-open').click(); await input.fill('Find this phrase'); await input.press('Enter');
  await expect(page.locator('.thread-search-result')).toHaveCount(1);
  await page.locator('#thread-search-close').click(); await page.locator('#thread-search-open').click();
  await expect(input).toHaveValue('Find this phrase'); await expect(status).toBeEmpty();
  await expect(page.locator('.thread-search-result')).toHaveCount(0);
  hold = true; await input.press('Enter'); await waiting;
  await expect(status).toHaveText('Searching…');
  await page.locator('#thread-search-close').click(); await page.locator('#thread-search-open').click();
  await expect(input).toHaveValue('Find this phrase'); await expect(status).toBeEmpty();
  release(); hold = false;
  await input.press('Enter'); await expect(page.locator('.thread-search-result')).toHaveCount(1);
  await expect(status).toContainText('1 result');
});

test('a response from a different import identity offers Retry', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, [['human', 'Find this phrase', new Date().toISOString()]]);
  let mismatch = true;
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`), async route => {
    const response = await route.fetch();
    if (new URL(route.request().url()).searchParams.has('search') && mismatch) {
      const json = await response.json(); json.import_identity = 'different';
      return route.fulfill({ status: 200, json });
    }
    return route.fulfill({ response });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#thread-search-open').click(); await page.locator('#thread-search-query').fill('Find this phrase');
  await page.locator('#thread-search-query').press('Enter');
  await expect(page.locator('#thread-search-status')).toContainText('The thread changed');
  mismatch = false; await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.thread-search-result')).toHaveCount(1);
});

test('held search jump is cancelled by closing or editing the query', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, Array.from({ length: 160 }, (_, i) => ['human', `History ${i}`, new Date(Date.now() - (160 - i) * 1000).toISOString()]));
  let latest, release, requested;
  const requestedPromise = () => new Promise(resolve => { requested = resolve; });
  let started = requestedPromise();
  let held = new Promise(resolve => { release = resolve; });
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`), async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('row')) { const response = await route.fetch(); expect(response.status()).toBe(200); requested(); await held; return route.fulfill({ response }); }
    const response = await route.fetch(); if (response.status() === 200) latest = await response.json(); return route.fulfill({ response });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.getByText('History 159')).toBeVisible();
  for (const action of ['close', 'edit']) {
    await page.locator('#thread-search-open').click();
    await page.locator('#thread-search-query').fill('History 2');
    await page.locator('#thread-search-query').press('Enter');
    await page.locator('.thread-search-result').last().click(); await started;
    if (action === 'close') await page.locator('#thread-search-close').click();
    else await page.locator('#thread-search-query').fill('changed');
    await page.waitForTimeout(300);
    const before = await page.evaluate(() => ({ y: scrollY, focus: document.activeElement.id, keys: [...document.querySelectorAll('#chat [data-key]')].map(n => n.dataset.key) }));
    release(); await page.waitForTimeout(250);
    expect(await page.evaluate(() => ({ y: scrollY, focus: document.activeElement.id, keys: [...document.querySelectorAll('#chat [data-key]')].map(n => n.dataset.key) }))).toEqual(before);
    if (action === 'edit') await page.locator('#thread-search-close').click();
    started = requestedPromise(); held = new Promise(resolve => { release = resolve; });
  }
});

test('a selected old bubble is redrawn before opening its updated search hit', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const at = new Date(Date.now() - 60000).toISOString();
  await ctx.timedTranscript(made.id, [['human', 'Before update', at]]);
  let latest;
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`), async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('search')) {
      const row = latest.page.rows.find(r => r.item?.text === 'After update');
      return route.fulfill({ json: { revision: latest.page.revision, import_identity: JSON.stringify(latest.thread.imported || null), has_more: false, hits: [{ key: row.key, author: 'You', at, excerpt: { before: '', match: 'After update', after: '', truncated_before: false, truncated_after: false } }] } });
    }
    const response = await route.fetch();
    if (response.status() === 200 && !url.searchParams.has('row')) {
      latest = await response.json();
      for (const row of latest.page.rows) if (['Before update', 'After update'].includes(row.item?.text)) row.key = 'stable-human-row';
      const headers = { ...response.headers() }; delete headers.etag; delete headers['content-length']; delete headers['content-encoding'];
      return route.fulfill({ status: 200, headers, json: latest });
    }
    return route.fulfill({ response });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const old = page.getByText('Before update'); await expect(old).toBeVisible();
  await old.evaluate(node => { const selection = getSelection(), range = document.createRange(); range.selectNodeContents(node); selection.removeAllRanges(); selection.addRange(range); });
  await ctx.timedTranscript(made.id, [['human', 'After update', at]]);
  await expect.poll(() => latest?.page.rows.some(r => r.item?.text === 'After update'), { timeout: 10000 }).toBe(true);
  await expect(old).toBeVisible();
  expect(latest.page.rows.find(r => r.item?.text === 'After update').key).toBe('stable-human-row');
  await page.locator('#thread-search-open').click(); await page.locator('#thread-search-query').fill('After update'); await page.locator('#thread-search-query').press('Enter');
  await page.locator('.thread-search-result').click();
  await expect(page.getByText('After update', { exact: true }).last()).toBeFocused();
});

test('same-text results open their own off-window rows without paging through history', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, Array.from({ length: 160 }, (_, i) => ['human', i === 2 || i === 4 ? 'Identical phrase' : `Message ${i}`, new Date(Date.now() - (160 - i) * 1000).toISOString()]));
  const base = `${ctx.server.url}/api/threads/${made.id}/chat`;
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const result = await page.evaluate(async url => (await fetch(url)).json(), base + '?compact=1&search=Identical+phrase');
  const targets = result.hits;
  expect(targets).toHaveLength(2); expect(targets[0].key).not.toBe(targets[1].key);
  let rowRequests = [], olderRequests = 0;
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`), async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('row')) rowRequests.push(url.searchParams.get('row'));
    if (url.searchParams.has('older')) olderRequests++;
    return route.continue();
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); await expect(page.getByText('Message 159')).toBeVisible();
  await page.locator('#thread-search-open').click(); await page.locator('#thread-search-query').fill('Identical phrase'); await page.locator('#thread-search-query').press('Enter');
  await page.locator('.thread-search-result').nth(0).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.dataset.key)).toBe(targets[0].key + '#1');
  await page.locator('.thread-search-result').nth(1).click();
  await expect.poll(() => page.evaluate(() => document.activeElement?.dataset.key)).toBe(targets[1].key + '#1');
  expect(rowRequests).toEqual([targets[0].key]); expect(olderRequests).toBe(0);
});

test('a deleted result offers an inline retry', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, [['human', 'Vanishing phrase', new Date().toISOString()]]);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#thread-search-open').click();
  await page.locator('#thread-search-query').fill('Vanishing phrase');
  await page.locator('#thread-search-query').press('Enter');
  await expect(page.locator('.thread-search-result')).toHaveCount(1);
  await ctx.timedTranscript(made.id, [['human', 'Replacement text', new Date().toISOString()]]);
  await expect(page.locator('#chat')).toContainText('Replacement text', { timeout: 15000 });
  await page.locator('.thread-search-result').click();
  await expect(page.locator('#thread-search-status')).toContainText('Search again');
  await page.locator('#thread-search-status').getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('#thread-search-status')).toContainText('No matches');
});

test('a pending search response is discarded after an import reset', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, [['human', 'Before import phrase', new Date().toISOString()]]);
  let imported = false, release, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`), async route => {
    const url = new URL(route.request().url());
    if (url.searchParams.has('search')) { const response = await route.fetch(); started(); await held; return route.fulfill({ response }); }
    const response = await route.fetch({ headers: { ...route.request().headers(), 'if-none-match': '' } });
    if (!imported || response.status() !== 200) return route.fulfill({ response });
    const data = await response.json(); data.thread.imported = { at: '2026-01-01T00:00:00Z', history: [] };
    const headers = { ...response.headers() }; delete headers.etag; delete headers['content-length']; delete headers['content-encoding'];
    return route.fulfill({ status: 200, headers, json: data });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#thread-search-open').click(); await page.locator('#thread-search-query').fill('Before import phrase');
  await page.locator('#thread-search-query').press('Enter'); await waiting; imported = true;
  await expect(page.locator('#thread-search-status')).toContainText('The thread changed', { timeout: 15000 });
  release(); await page.waitForTimeout(300);
  await expect(page.locator('.thread-search-result')).toHaveCount(0);
  await expect(page.locator('#thread-search-status')).toContainText('The thread changed');
});

test('capped results remain scrollable', { tag: '@firefox' }, async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, Array.from({ length: 35 }, (_, i) => ['human', `Cap phrase ${i}`, new Date(Date.now() - (35 - i) * 1000).toISOString()]));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#thread-search-open').click(); await page.locator('#thread-search-query').fill('Cap phrase');
  await page.locator('#thread-search-query').press('Enter');
  await expect(page.locator('.thread-search-result')).toHaveCount(30);
  await expect(page.locator('#thread-search-status')).toContainText('More results available');
  const list = page.locator('#thread-search-results');
  expect(await list.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await list.locator('button').last().scrollIntoViewIfNeeded();
  expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
});

for (const [name, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1440, height: 900 }]]) {
  test(`${name}: closed search opener and jump controls remain reachable`, { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize(viewport);
    const made = await ctx.make({ cli: 'claude' });
    const start = Date.now() - 200000;
    await ctx.timedTranscript(made.id, Array.from({ length: 160 }, (_, i) => ['human', `History ${i}`, new Date(start + i * 1000).toISOString()]));
    const at = new Date(start - 1000).toISOString();
    await ctx.patch(made.id, t => t.cards.push({ id: 'historic-decision', kind: 'question', question: 'Earlier decision', at, created_at: at, answered: false, options: [{ id: 'go', label: 'Choose this' }] }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.getByText('History 159')).toBeVisible();
    const opener = page.locator('#thread-search-open'), decision = page.locator('#jump-decision'), latest = page.locator('#jump-bottom');
    await expect(decision).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0)); await expect(latest).toBeVisible();
    const boxes = await Promise.all((name === 'phone' ? [decision, latest] : [opener, decision, latest]).map(el => el.boundingBox()));
    for (let i = 0; i < boxes.length; i++) {
      expect(boxes[i].x).toBeGreaterThanOrEqual(0); expect(boxes[i].x + boxes[i].width).toBeLessThanOrEqual(viewport.width);
      for (let j = i + 1; j < boxes.length; j++) expect(boxes[i].x + boxes[i].width <= boxes[j].x || boxes[j].x + boxes[j].width <= boxes[i].x || boxes[i].y + boxes[i].height <= boxes[j].y || boxes[j].y + boxes[j].height <= boxes[i].y).toBe(true);
    }
    await decision.click(); await expect(page.locator('#chat #card-historic-decision')).toBeFocused();
    await expect(latest).toBeVisible(); await latest.click(); await expect(page.getByText('History 159')).toBeVisible();
    if (name === 'phone') { await page.locator('#head-menu-toggle').click(); await page.locator('.head-search-action').click(); } else await opener.click();
    await expect(page.locator('#thread-search-query')).toBeFocused();
  });
}

test('menu Escape preserves focused search and breakpoint returns focus to the current opener', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, [['human', 'kept phrase', new Date().toISOString()]]);
  let hold = false, release, started;
  const waiting = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { release = resolve; });
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`) && url.searchParams.has('search'), async route => {
    const response = await route.fetch(); if (hold) { started(); await held; } await route.fulfill({ response });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.locator('#head-menu-toggle').click(); await page.locator('.head-search-action').click();
  const input = page.locator('#thread-search-query'); await input.fill('kept'); await input.press('Enter');
  await expect(page.locator('.thread-search-result')).toHaveCount(1);
  await page.locator('#head-menu-toggle').evaluate(el => el.click()); await input.focus();
  await input.press('Escape'); await expect(page.locator('#head-menu')).toBeHidden();
  await expect(input).toHaveValue('kept'); await expect(page.locator('#thread-search')).toBeVisible();
  await expect(page.locator('.thread-search-result')).toHaveCount(1);
  hold = true; await input.focus(); await input.press('Enter');
  await Promise.race([waiting, new Promise((_, reject) => setTimeout(() => reject(new Error('search request timed out')), 10000))]);
  await page.locator('#head-menu-toggle').evaluate(el => el.click()); await input.focus(); await page.keyboard.press('Escape');
  await expect(page.locator('#thread-search-status')).toHaveText('Searching…');
  hold = false; release(); await expect(page.locator('.thread-search-result')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Search this thread' })).toHaveCount(0);
  await input.focus(); await page.setViewportSize({ width: 900, height: 900 }); await expect(input).toBeFocused();
  await expect(page.locator('#thread-search-open')).toBeVisible();
  await page.evaluate(() => { const original = HTMLElement.prototype.focus; HTMLElement.prototype.focus = function(options) { window.lastFocusOptions = options; return original.call(this, options); }; });
  await page.locator('#thread-search-close').click();
  await expect(page.locator('#thread-search-open')).toBeFocused();
  expect(await page.evaluate(() => window.lastFocusOptions?.preventScroll)).toBe(true);
  await page.locator('#thread-search-open').click(); await page.setViewportSize({ width: 899, height: 844 });
  await expect(input).toBeFocused(); await page.keyboard.press('Escape');
  await expect(page.locator('#head-menu-toggle')).toBeFocused();
  expect(await page.evaluate(() => window.lastFocusOptions?.preventScroll)).toBe(true);
});

for (const mismatch of [false, true]) test(`a held ${mismatch ? 'stale' : 'current'} result does not navigate behind the Assistant sheet and can be selected again`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(async () => { await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) }); });
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, Array.from({ length: 160 }, (_, i) => ['human', `History ${i}`, new Date(Date.now() - (160 - i) * 1000).toISOString()]));
  let release, started; const waiting = new Promise(resolve => { started = resolve; });
  const held = new Promise(resolve => { release = resolve; }); let hold = true;
  await page.route(url => url.pathname.endsWith(`/threads/${made.id}/chat`) && url.searchParams.has('row'), async route => {
    const response = await route.fetch(); if (hold) { const body = await response.json(); if (mismatch) body.page.revision = 'mismatched-revision'; started(); await held; return route.fulfill({ response, json: body }); } await route.fulfill({ response });
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); await expect(page.getByText('History 159')).toBeVisible();
  await page.locator('#head-menu-toggle').click(); await page.locator('.head-search-action').click();
  await page.locator('#thread-search-query').fill('History 2'); await page.locator('#thread-search-query').press('Enter');
  await page.locator('.thread-search-result').last().click();
  await Promise.race([waiting, new Promise((_, reject) => setTimeout(() => reject(new Error('row request timed out')), 10000))]);
  await page.locator('.wc-asst-float').click(); await expect(page.locator('.wc-asst-panel')).toBeVisible();
  const before = await page.evaluate(() => ({ y: scrollY, keys: [...document.querySelectorAll('#chat [data-key]')].map(n => n.dataset.key), focus: document.activeElement?.outerHTML }));
  const response = page.waitForResponse(url => url.url().includes('/chat?') && new URL(url.url()).searchParams.has('row'), { timeout: 10000 });
  hold = false; release(); await response;
  if (mismatch) await expect(page.getByText('The thread changed. Search again to open this message.')).toBeVisible();
  else await expect(page.locator('#thread-search-status')).toContainText('Select a result');
  expect(await page.evaluate(() => ({ y: scrollY, keys: [...document.querySelectorAll('#chat [data-key]')].map(n => n.dataset.key), focus: document.activeElement?.outerHTML }))).toEqual(before);
  await page.keyboard.press('Escape'); await expect(page.locator('.wc-asst-panel')).toBeHidden();
  if (mismatch) await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.locator('.thread-search-result').last()).toBeVisible();
  await page.locator('.thread-search-result').last().click(); await expect(page.getByText('History 2', { exact: true }).last()).toBeFocused();
});
