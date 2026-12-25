'use strict';
// The helper agents strip inside the thread composer. The /helpers route is mocked here, so this
// suite proves the page without the backend; the integrated route is checked by the sub-lead.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); await page.setViewportSize({ width: 390, height: 844 }); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });

const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
const helper = (name, title, step, over = {}) => ({ name, title, role: 'worker', state: 'working', step, since: ago(3), stuck: null, ...over });

// A session the page sees as live. The fake machine knows none of them, and the hub's sweep ends a live session the
// machine does not list unless it is `waiting` (a start held for an account), so they are seeded that way to stay live.
const liveSession = (t, name, role = 'worker') => ({ ...t.sessions[0], name, role, live: true, status: 'waiting', created_at: '2030-01-01T00:00:00Z' });
// A thread with a live lead and the given live non-lead sessions.
async function seed(names = ['w-1'], extra = {}) {
  const made = await ctx.make({ cli: 'claude', title: extra.title || 'Helper strip thread' });
  await ctx.patch(made.id, (t) => {
    t.sessions[0].live = true;
    for (const name of names) t.sessions.push(liveSession(t, name));
  });
  return made;
}
// Mocks GET /threads/:id/helpers from a mutable state object and counts requests. While `state.gate` is a promise
// the answer is held in flight (counted in `state.held`); its body is whatever the helpers were when it was asked.
async function mockHelpers(page, id, state) {
  state.requests = 0; state.held = 0;
  await page.route((url) => url.pathname.endsWith(`/api/threads/${id}/helpers`), async (route) => {
    state.requests++;
    const fail = state.fail, body = { helpers: state.helpers };
    if (state.gate) { state.held++; await state.gate; }
    if (fail) return route.fulfill({ status: 500, json: { error: 'boom' } });
    return route.fulfill({ status: 200, json: body });
  });
}
// Resolves when the page receives a 200 chat answer whose thread satisfies `want`.
const chatSays = (page, id, want) => page.waitForResponse(async (r) => {
  if (!new URL(r.url()).pathname.endsWith(`/api/threads/${id}/chat`) || r.status() !== 200) return false;
  const body = await r.json().catch(() => null);
  return !!body && !!body.thread && want(body.thread);
});
const liveHelpers = (t) => (t.sessions || []).some((s) => s.live && s.role !== 'lead');
// Records the summary text each time the strip is drawn while visible, so even a one-frame flash is seen.
const watchStrip = (page) => page.evaluate(() => {
  window.__seen = []; const box = document.getElementById('helpers');
  new MutationObserver(() => { if (!box.hidden) window.__seen.push(document.getElementById('helpers-summary').textContent); }).observe(box, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden'] });
});
async function open(page, id) { await page.goto(`${ctx.server.url}/app/thread?id=${id}`); await expect(page.locator('#head h1')).toBeVisible(); }
const strip = (page) => page.locator('#composer #helpers');
const toggle = (page) => page.locator('#helpers-toggle');
const rows = (page) => page.locator('#helpers-list .hrow');
// The toggle's chevron has finished turning to point down (a quarter turn: matrix b is 1).
const chevronDown = (page) => expect.poll(() => toggle(page).locator('.hchev').evaluate((e) => Math.round(new DOMMatrix(getComputedStyle(e).transform).b * 100) / 100)).toBe(1);
const noHScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test('no live helper: the strip is invisible and the route is never fetched', async ({ page }) => {
  const made = await seed([]);
  const state = { helpers: [helper('w-1', 'Never shown', 'x')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id);
  await page.waitForTimeout(2600);
  await expect(strip(page)).toBeHidden();
  expect(state.requests).toBe(0);
});

test('a live helper with an empty list keeps the strip hidden', async ({ page }) => {
  const made = await seed(['w-1']);
  const state = { helpers: [] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id);
  await expect.poll(() => state.requests).toBeGreaterThan(0);
  await expect(strip(page)).toBeHidden();
});

test('collapsed summary with the latest step; expands, collapses and is remembered per thread', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(['w-1', 'w-2']);
  const other = await seed(['w-1']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Reading thread.js', { since: ago(5) }), helper('w-2', 'Review the plan', 'Checking the Spec', { role: 'reviewer', since: ago(1) })] };
  await mockHelpers(page, made.id, state); await mockHelpers(page, other.id, { helpers: state.helpers });
  await open(page, made.id);
  await expect(strip(page)).toBeVisible();
  await expect(page.locator('#helpers-summary')).toHaveText('2 agents working · Checking the Spec');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#helpers-list')).toBeHidden();
  expect((await toggle(page).boundingBox()).height).toBeGreaterThanOrEqual(44);
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(rows(page)).toHaveCount(2);
  await chevronDown(page);
  await expect(rows(page).first()).toContainText('Map the tracker');
  await expect(rows(page).first().locator('.hrole')).toHaveText('worker');
  await expect(rows(page).first().locator('.htime')).toHaveText('5m');
  await page.reload(); await expect(rows(page)).toHaveCount(2);                // saved for this thread
  await open(page, other.id); await expect(strip(page)).toBeVisible();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');          // another thread keeps its own state
  await open(page, made.id); await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('#helpers-list')).toBeHidden();
  await page.reload(); await expect(toggle(page)).toHaveAttribute('aria-expanded', 'false');
});

test('a stuck helper turns the panel and dot amber and its badge replaces the elapsed time', async ({ page }) => {
  const made = await seed(['w-1', 'w-2']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Reading thread.js'), helper('w-2', 'Review the plan', null, { role: 'reviewer', stuck: { reason: 'Quiet 12m' } })] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id);
  await expect(page.locator('#helpers-summary')).toHaveText('1 agent working · 1 may be stuck · Reading thread.js');
  await expect(strip(page)).toHaveClass(/amber/);
  const amber = await strip(page).evaluate((e) => getComputedStyle(e).borderTopColor);
  await toggle(page).click();
  expect(await rows(page).nth(0).evaluate((e) => getComputedStyle(e.querySelector('.hdot')).backgroundColor)).not.toBe(await rows(page).nth(1).evaluate((e) => getComputedStyle(e.querySelector('.hdot')).backgroundColor));
  await expect(rows(page).nth(1).locator('.hbadge')).toHaveText('Quiet 12m');
  await expect(rows(page).nth(1).locator('.htime')).toHaveCount(0);
  await expect(rows(page).nth(1)).not.toContainText('Quiet 12m ·');
  await expect(rows(page).nth(1).locator('.htext span')).toHaveCount(0);   // reason is not repeated as a step
  await expect(rows(page).nth(0).locator('.htime')).toBeVisible();
  expect(amber).not.toBe(await page.locator('#composer .composer-box').evaluate((e) => getComputedStyle(e).borderTopColor));
  // A longer reason at 390px wraps inside its badge and the row grows: no text is cut off and nothing clips sideways.
  state.helpers[1].stuck = { reason: 'An agent stopped without reporting' };
  await page.reload(); await expect(toggle(page)).toBeVisible();
  if ((await toggle(page).getAttribute('aria-expanded')) !== 'true') await toggle(page).click();
  const long = rows(page).nth(1);
  await expect(long.locator('.hbadge')).toHaveText('An agent stopped without reporting');
  await expect(long.locator('.htime')).toHaveCount(0);
  await expect(long.locator('.htext span')).toHaveCount(0);
  const fit = await long.locator('.hbadge').evaluate((e) => ({ sw: e.scrollWidth, cw: e.clientWidth }));
  expect(fit.sw).toBeLessThanOrEqual(fit.cw);
});

test('a row opens the Agents screen with the exact query', async ({ page }) => {
  const made = await seed(['w-1']);
  const name = 'wc-' + made.id + '-worker & 1';
  const state = { helpers: [helper(name, '<b>bold</b> title', '<i>step</i>')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id); await toggle(page).click();
  await expect(rows(page).first().locator('b')).toHaveText('<b>bold</b> title');   // text, never HTML
  await expect(rows(page).first().locator('.htext span')).toHaveText('<i>step</i>');
  const want = `/wheelchair/app/agents?lead=${encodeURIComponent(made.id)}&agent=${encodeURIComponent(name)}`;
  expect(await rows(page).first().getAttribute('href')).toBe(want);
  const nav = page.waitForRequest((r) => r.isNavigationRequest() && new URL(r.url()).pathname.endsWith('/app/agents'));
  await rows(page).first().click();
  const url = new URL((await nav).url());
  expect(url.searchParams.get('lead')).toBe(made.id);
  expect(url.searchParams.get('agent')).toBe(name);
});

test('the strip goes when the helper finishes', async ({ page }) => {
  const made = await seed(['w-1']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Reading')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id); await expect(strip(page)).toBeVisible();
  state.helpers = [];
  await expect(strip(page)).toBeHidden({ timeout: 6000 });
  await ctx.patch(made.id, (t) => { t.sessions.find((s) => s.name === 'w-1').live = false; });
  state.helpers = [helper('w-1', 'x', 'y')];
  await page.waitForTimeout(2600);                     // the chat poll learns the session is gone
  const before = state.requests;
  await page.waitForTimeout(2600);
  expect(state.requests).toBe(before);                 // no live non-lead session: no fetch, still hidden
  await expect(strip(page)).toBeHidden();
});

test('a lone account-held helper reads as waiting for an account', async ({ page }) => {
  const made = await seed(['w-1']);
  await mockHelpers(page, made.id, { helpers: [helper('w-1', 'Start the build', 'Waiting for an account', { state: 'not-started' })] });
  await open(page, made.id);
  await expect(page.locator('#helpers-summary')).toHaveText('1 waiting for an account');
  await expect(strip(page)).not.toHaveClass(/amber/);
});

test('with a long transcript scrolled up the strip stays above the composer and under the jump buttons', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(['w-1']);
  for (let i = 0; i < 30; i++) await ctx.post(made.id, { kind: 'needs', title: `Thing ${i}`, body: 'Line one.\nLine two.\nLine three.' });
  await mockHelpers(page, made.id, { helpers: [helper('w-1', 'Map the tracker', 'Reading')] });
  await open(page, made.id);
  await expect(page.locator('#chat')).toContainText('Thing 29');
  await toggle(page).click();
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator('#jump-bottom')).toBeVisible();
  const [s, c, j, vh] = await Promise.all([strip(page).boundingBox(), page.locator('#composer .composer-box').boundingBox(), page.locator('#jump-bottom').boundingBox(), page.evaluate(() => innerHeight)]);
  expect(s.y).toBeGreaterThanOrEqual(0); expect(s.y + s.height).toBeLessThanOrEqual(c.y + 1); expect(c.y + c.height).toBeLessThanOrEqual(vh + 1);
  expect(j.y + j.height).toBeLessThanOrEqual(s.y);               // jump tools sit above the strip
  await page.locator('#jump-bottom').click();
  await expect.poll(() => page.evaluate(() => document.body.scrollHeight - (innerHeight + scrollY))).toBeLessThan(5);
});

test('overflow stays inside the capped list', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(['w-1']);
  await mockHelpers(page, made.id, { helpers: Array.from({ length: 12 }, (_, i) => helper('w-' + i, 'Helper number ' + i, 'Step ' + i)) });
  await open(page, made.id); await toggle(page).click();
  await expect(rows(page)).toHaveCount(12);
  const m = await page.locator('#helpers-list').evaluate((e) => ({ ch: e.clientHeight, sh: e.scrollHeight, oy: getComputedStyle(e).overflowY, vh: innerHeight }));
  expect(m.sh).toBeGreaterThan(m.ch); expect(m.oy).toBe('auto');
  expect(m.ch).toBeLessThanOrEqual(Math.max(m.vh * 0.3, 0) + 1); expect(m.ch).toBeLessThanOrEqual(4 * 52 + 1);
  const before = await page.evaluate(() => scrollY);
  await page.locator('#helpers-list').evaluate((e) => { e.scrollTop = 500; });
  await expect.poll(() => page.locator('#helpers-list').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  await page.waitForTimeout(2300);                                // a poll keeps the list scrolled
  expect(await page.locator('#helpers-list').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollY)).toBe(before);
  expect(await noHScroll(page)).toBe(true);
  // Even when the visible viewport is shorter than a row divided by the cap, the cap still wins.
  await page.setViewportSize({ width: 390, height: 160 });
  await expect.poll(() => page.locator('#helpers-list').evaluate((e) => e.clientHeight)).toBeLessThanOrEqual(48);
});

test('phone with the build pin and the strip both expanded still shows conversation', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(['w-1', 'w-2', 'w-3', 'w-4', 'w-5']);
  const statuses = ['done', 'in_progress', 'pending', 'blocked'];
  const tasks = Array.from({ length: 20 }, (_, i) => ({ id: `T${i + 1}`, title: `Task ${i + 1}`, status: statuses[i % 4] }));
  await ctx.post(made.id, { kind: 'progress', done: 5, total: 20, machines: [], choice_waiting: false, tasks });
  await ctx.post(made.id, { kind: 'needs', title: 'Conversation line', body: 'Visible text.' });
  await mockHelpers(page, made.id, { helpers: Array.from({ length: 5 }, (_, i) => helper('w-' + (i + 1), 'Helper ' + i, 'Step ' + i)) });
  await open(page, made.id);
  await page.locator('#pinned .progress-toggle').click();
  await toggle(page).click();
  await expect(rows(page)).toHaveCount(5);
  const pins = await page.locator('#pinned').boundingBox(), comp = await page.locator('#composer').boundingBox();
  expect(comp.y - (pins.y + pins.height)).toBeGreaterThanOrEqual(60);   // open middle of the screen
  // A short phone with the keyboard up: both panels still leave a line of chat, the helper list scrolls and the pin stays open.
  await page.setViewportSize({ width: 390, height: 550 });
  await expect(page.locator('#pinned .progress-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(rows(page)).toHaveCount(5);
  const short = await page.locator('#pinned').boundingBox(), shortComp = await page.locator('#composer').boundingBox();
  expect(shortComp.y - (short.y + short.height)).toBeGreaterThanOrEqual(20);
  await expect(page.locator('#helpers-list')).toBeVisible();
  const list = await page.locator('#helpers-list').evaluate((e) => ({ ch: e.clientHeight, sh: e.scrollHeight, oy: getComputedStyle(e).overflowY }));
  expect(list.sh).toBeGreaterThan(list.ch); expect(list.oy).toBe('auto');
  // The short-phone cap holds the helper list to one row (52px) while both panels are open.
  expect(list.ch).toBeLessThanOrEqual(52);
  expect(await page.locator('#helpers-list').evaluate((e) => parseFloat(getComputedStyle(e).maxHeight))).toBeLessThanOrEqual(52);
  await page.locator('#helpers-list').evaluate((e) => { e.scrollTop = 200; });
  await expect.poll(() => page.locator('#helpers-list').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  // The draft grows to its 120px limit: both panels stay open and the chat still shows a line between them.
  await page.locator('#composer textarea').fill(Array.from({ length: 10 }, (_, i) => 'Draft line ' + (i + 1)).join('\n'));
  await expect.poll(() => page.locator('#composer textarea').evaluate((e) => e.offsetHeight)).toBe(120);
  await expect(page.locator('#pinned .progress-toggle')).toHaveAttribute('aria-expanded', 'true');
  await expect(toggle(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#helpers-list')).toBeVisible();
  // The cap still holds at the grown draft: the helper list stays at one row, so the chat line below is not squeezed.
  expect(await page.locator('#helpers-list').evaluate((e) => e.clientHeight)).toBeLessThanOrEqual(52);
  await expect.poll(async () => {
    const p = await page.locator('#pinned').boundingBox(), c = await page.locator('#composer').boundingBox();
    return c.y - (p.y + p.height);
  }).toBeGreaterThanOrEqual(20);
  const full = await page.locator('#helpers-list').evaluate((e) => ({ ch: e.clientHeight, sh: e.scrollHeight, oy: getComputedStyle(e).overflowY }));
  expect(full.sh).toBeGreaterThan(full.ch); expect(full.oy).toBe('auto');
  await page.locator('#helpers-list').evaluate((e) => { e.scrollTop = 0; });
  await page.locator('#helpers-list').evaluate((e) => { e.scrollTop = 200; });
  await expect.poll(() => page.locator('#helpers-list').evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
});

test('a 304 chat poll with changed helpers updates the strip; a failed helpers fetch keeps it while chat still refreshes', async ({ page }) => {
  const made = await seed(['w-1']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Reading thread.js')] };
  await mockHelpers(page, made.id, state);
  const statuses = [];
  page.on('response', (r) => { const u = new URL(r.url()); if (u.pathname.endsWith(`/api/threads/${made.id}/chat`)) statuses.push(r.status()); });
  await open(page, made.id);
  await expect(page.locator('#helpers-summary')).toHaveText('1 agent working · Reading thread.js');
  await expect.poll(() => statuses.includes(304), { timeout: 8000 }).toBe(true);
  const mark = statuses.length;
  state.helpers = [helper('w-1', 'Map the tracker', 'Writing the report'), helper('w-9', 'Another', 'Checking', { since: ago(0) })];
  await expect(page.locator('#helpers-summary')).toHaveText('2 agents working · Checking', { timeout: 6000 });
  await expect.poll(() => statuses.length).toBeGreaterThan(mark);     // chat polled again while the strip changed...
  expect(statuses.slice(mark).every((s) => s === 304)).toBe(true);    // ...and every one of those answers was a 304
  // Helpers fail: the last strip stays, no error shown, and real chat changes still land.
  state.fail = true; const failed = state.requests;
  await ctx.patch(made.id, (t) => { t.title = 'Renamed during failure'; });
  await ctx.post(made.id, { kind: 'needs', title: 'Posted during failure', body: 'Chat is still polling.' });
  await expect(page.locator('#head h1')).toHaveText('Renamed during failure', { timeout: 8000 });
  await expect(page.locator('#chat')).toContainText('Posted during failure', { timeout: 8000 });
  expect(state.requests).toBeGreaterThan(failed);
  await expect(strip(page)).toBeVisible();
  await expect(page.locator('#helpers-summary')).toHaveText('2 agents working · Checking');
  await expect(page.locator('body')).not.toContainText('Could not load');
  // Back to healthy: the strip follows again.
  state.fail = false; state.helpers = [helper('w-1', 'Map the tracker', 'Done soon')];
  await expect(page.locator('#helpers-summary')).toHaveText('1 agent working · Done soon', { timeout: 6000 });
});

test('a new turn with the same title and step updates the elapsed time and the latest step', async ({ page }) => {
  const made = await seed(['w-1', 'w-2']);
  const turns = (a, b) => [helper('w-1', 'Map the tracker', 'Reading', { since: ago(a) }), helper('w-2', 'Review the plan', 'Writing', { role: 'reviewer', since: ago(b) })];
  const state = { helpers: turns(10, 2) };
  await mockHelpers(page, made.id, state);
  await open(page, made.id); await toggle(page).click();
  const times = page.locator('#helpers-list .htime');
  await expect(page.locator('#helpers-summary')).toHaveText('2 agents working · Writing');
  await expect(times.nth(0)).toHaveText('10m'); await expect(times.nth(1)).toHaveText('2m');
  // The same two helpers with the same titles and steps, but each began a new turn and w-1 is now the newer one.
  state.helpers = turns(1, 20);
  await expect(page.locator('#helpers-summary')).toHaveText('2 agents working · Reading', { timeout: 6000 });
  await expect(times.nth(0)).toHaveText('1m'); await expect(times.nth(1)).toHaveText('20m');
});

test('only working and waiting helpers count as working; starting and account-held rows never take the latest step', async ({ page }) => {
  const made = await seed(['w-1', 'w-2', 'w-3', 'w-4', 'w-5']);
  const state = { helpers: [
    helper('w-1', 'Map the tracker', 'Reading thread.js', { since: ago(12) }),
    helper('w-2', 'Review the plan', 'Checking the Spec', { role: 'reviewer', since: ago(6) }),                       // the latest working one
    helper('w-3', 'Build the strip', 'Opening files', { state: 'not-started', since: ago(2) }),                         // newer, but only starting
    helper('w-4', 'Run the workers', 'Waiting for its workers', { role: 'sub-lead', state: 'waiting', since: ago(1) }), // newer, but waiting on its children
    helper('w-5', 'Start the review', 'Waiting for an account', { state: 'not-started', since: ago(0) }),
  ] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id);
  await expect(page.locator('#helpers-summary')).toHaveText('3 agents working · 1 waiting for an account · Checking the Spec');
  await toggle(page).click();
  await expect(rows(page)).toHaveCount(5);                                    // starting and waiting rows still have a row
  await expect(rows(page).nth(2)).toContainText('Build the strip');
  await expect(rows(page).nth(2).locator('.htime')).toBeVisible();
  // Nothing but starting helpers: the summary is empty, and the toggle is named by its label instead of its text.
  state.helpers = [helper('w-3', 'Build the strip', null, { state: 'not-started', since: ago(0) })];
  await expect(page.locator('#helpers-summary')).toHaveText('', { timeout: 6000 });
  await expect(page.getByRole('button', { name: 'Show helper agents', exact: true })).toHaveAttribute('id', 'helpers-toggle');
  await expect(strip(page)).not.toHaveClass(/amber/);
  await expect(rows(page)).toHaveCount(1);
  state.helpers = [helper('w-3', 'Build the strip', null, { state: 'not-started' }), helper('w-4', 'Map the tracker', 'Opening files', { state: 'not-started' })];
  await expect(rows(page)).toHaveCount(2);
  await expect(page.locator('#helpers-summary')).toHaveText('', { timeout: 6000 });
  await expect(page.getByRole('button', { name: 'Show helper agents', exact: true })).toHaveAttribute('id', 'helpers-toggle');
  // Beside an account hold it is the hold that is counted; beside a stuck one, the stuck count.
  state.helpers = [helper('w-3', 'Build the strip', null, { state: 'not-started' }), helper('w-5', 'Start the review', 'Waiting for an account', { state: 'not-started' })];
  await expect(page.locator('#helpers-summary')).toHaveText('1 waiting for an account', { timeout: 6000 });
  await expect(page.getByRole('button', { name: '1 waiting for an account', exact: true })).toHaveAttribute('id', 'helpers-toggle');
  state.helpers = [helper('w-3', 'Build the strip', null, { state: 'not-started' }), helper('w-2', 'Review the plan', null, { role: 'reviewer', state: 'idle', stuck: { reason: 'Quiet 12m' } })];
  await expect(page.locator('#helpers-summary')).toHaveText('1 may be stuck', { timeout: 6000 });
  await expect(strip(page)).toHaveClass(/amber/);
});

test('the strip leaves with the last live helper at once, and a slow answer cannot bring it back', async ({ page }) => {
  const made = await seed(['w-1']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Stale step')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id); await expect(strip(page)).toBeVisible();
  await watchStrip(page);
  let release; state.gate = new Promise((resolve) => { release = resolve; });
  await expect.poll(() => state.held, { timeout: 6000 }).toBeGreaterThan(0);          // an answer is now in flight
  const gone = chatSays(page, made.id, (t) => !liveHelpers(t));
  await ctx.patch(made.id, (t) => { t.sessions.find((s) => s.name === 'w-1').live = false; });
  await gone;                                                                          // the chat learns the last helper is gone
  await expect(strip(page)).toBeHidden({ timeout: 1000 });                             // hidden by the chat's answer, not by the next helpers poll
  await page.evaluate(() => { window.__seen = []; });
  const asked = state.requests;
  const landed = page.waitForResponse((r) => new URL(r.url()).pathname.endsWith(`/api/threads/${made.id}/helpers`));
  state.gate = null; release();                                                        // the old answer arrives, still listing the helper
  await landed; await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.__seen)).toEqual([]);                        // not even for a moment
  await expect(strip(page)).toBeHidden();
  await expect(page.locator('#helpers-summary')).toHaveText('');
  expect(state.requests).toBe(asked);                                                  // and nothing else was asked meanwhile
});

test('an answer asked before the helpers changed is discarded even when the chat lists a live helper again', async ({ page }) => {
  const made = await seed(['w-1']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Stale step')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id); await expect(strip(page)).toBeVisible();
  await watchStrip(page);
  let release; state.gate = new Promise((resolve) => { release = resolve; });
  await expect.poll(() => state.held, { timeout: 6000 }).toBeGreaterThan(0);
  const gone = chatSays(page, made.id, (t) => !liveHelpers(t));
  await ctx.patch(made.id, (t) => { t.sessions.find((s) => s.name === 'w-1').live = false; });
  await gone; await expect(strip(page)).toBeHidden({ timeout: 1000 });
  // A different helper starts before the held answer comes back; the server now describes only that one.
  state.helpers = [helper('w-2', 'Review the plan', 'Fresh step', { role: 'reviewer' })];
  const back = chatSays(page, made.id, liveHelpers);
  await ctx.patch(made.id, (t) => { t.sessions.push(liveSession(t, 'w-2', 'reviewer')); });
  await back;
  state.gate = null; release();
  await expect(page.locator('#helpers-summary')).toHaveText('1 agent working · Fresh step', { timeout: 6000 });
  expect(await page.evaluate(() => window.__seen)).not.toContain('1 agent working · Stale step');
});

test('an archived thread hides the strip at once and stops fetching', async ({ page }) => {
  const made = await seed(['w-1']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Reading')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id); await expect(strip(page)).toBeVisible();
  const archived = chatSays(page, made.id, (t) => t.archived === true);
  await ctx.patch(made.id, (t) => { t.archived = true; });
  await archived;
  await expect(strip(page)).toBeHidden({ timeout: 1000 });
  const asked = state.requests;
  await page.waitForTimeout(2600);
  expect(state.requests).toBe(asked);
  await expect(strip(page)).toBeHidden();
});

test('a lead handoff hides the strip with the composer, and it comes back afterwards', async ({ page }) => {
  const made = await seed(['w-1']);
  const state = { helpers: [helper('w-1', 'Map the tracker', 'Reading')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id); await expect(strip(page)).toBeVisible();
  const during = chatSays(page, made.id, (t) => !!t.handoff_op);
  await ctx.patch(made.id, (t) => { t.handoff_op = { kind: 'create', state: 'running' }; });
  await during;
  await expect(page.locator('#composer')).toBeHidden({ timeout: 1000 });
  await expect(strip(page)).toBeHidden();
  const asked = state.requests;
  await page.waitForTimeout(2600);
  expect(state.requests).toBe(asked);                                                  // no fetching while it is hidden
  // The hub stops a thread's sessions while a handoff runs, so the helper is started again once it is over.
  await ctx.patch(made.id, (t) => { t.handoff_op = null; t.sessions.find((s) => s.name === 'w-1').live = true; });
  await expect(strip(page)).toBeVisible({ timeout: 8000 });
  await expect(page.locator('#helpers-summary')).toHaveText('1 agent working · Reading');
});

test('a reader at the bottom of a long chat is still at the bottom when the strip appears and goes', { tag: '@firefox' }, async ({ page }) => {
  const made = await seed(['w-1']);
  for (let i = 0; i < 30; i++) await ctx.post(made.id, { kind: 'needs', title: `Thing ${i}`, body: 'Line one.\nLine two.' });
  const state = { helpers: [] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id);
  await expect(page.locator('#chat')).toContainText('Thing 29');
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const atBottom = () => page.evaluate(() => document.body.scrollHeight - (innerHeight + scrollY));
  const clear = async () => { const [last, comp] = await Promise.all([page.locator('#chat').evaluate((e) => e.lastElementChild.getBoundingClientRect().bottom), page.locator('#composer').boundingBox()]); return last <= comp.y + 1; };
  expect(await atBottom()).toBeLessThan(5);
  state.helpers = [helper('w-1', 'Map the tracker', 'Reading')];
  await expect(strip(page)).toBeVisible({ timeout: 6000 });
  await expect.poll(atBottom).toBeLessThan(5);
  expect(await clear()).toBe(true);                                                   // the newest message is not under the strip
  await toggle(page).click();
  await expect.poll(atBottom).toBeLessThan(5);
  expect(await clear()).toBe(true);
  state.helpers = [];
  await expect(strip(page)).toBeHidden({ timeout: 6000 });
  await expect.poll(atBottom).toBeLessThan(5);
});

// Screenshots for comparison against the four agreed mockups. Written outside the repo when WC_SHOT_DIR is set.
const SHOTS = process.env.WC_SHOT_DIR;
for (const [state, helpers, size, file] of [
  ['working', [helper('w-1', 'Map how agent activity is tracked', 'Reading thread.js', { role: 'mapper', since: ago(3) }), helper('w-2', 'Review the plan', 'Checking the Spec', { role: 'reviewer', since: ago(1) })], { width: 390, height: 844 }, 'working-phone'],
  ['working', null, { width: 1280, height: 800 }, 'working-desktop'],
  ['stuck', [helper('w-1', 'Map how agent activity is tracked', 'Reading thread.js', { role: 'mapper', since: ago(4) }), helper('w-2', 'Review the plan', null, { role: 'reviewer', stuck: { reason: 'Quiet 12m' } })], { width: 390, height: 844 }, 'stuck-phone'],
  ['stuck', null, { width: 1280, height: 800 }, 'stuck-desktop'],
]) {
  test(`${file} screenshot at ${size.width}x${size.height}`, async ({ page }) => {
    test.skip(!SHOTS, 'WC_SHOT_DIR not set');
    const made = await seed(['w-1', 'w-2'], { title: 'Show helper agents in thread' });
    const list = helpers || (state === 'working'
      ? [helper('w-1', 'Map how agent activity is tracked', 'Reading thread.js', { role: 'mapper', since: ago(3) }), helper('w-2', 'Review the plan', 'Checking the Spec', { role: 'reviewer', since: ago(1) })]
      : [helper('w-1', 'Map how agent activity is tracked', 'Reading thread.js', { role: 'mapper', since: ago(4) }), helper('w-2', 'Review the plan', null, { role: 'reviewer', stuck: { reason: 'Quiet 12m' } })]);
    await ctx.post(made.id, { kind: 'progress', stage: 'review', pass: 1, phase: 'checking', machines: [], choice_waiting: false });
    await mockHelpers(page, made.id, { helpers: list });
    await page.setViewportSize(size);
    await open(page, made.id); await toggle(page).click(); await expect(rows(page)).toHaveCount(2); await chevronDown(page);
    await fs.mkdir(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `built-${file}.png`) });
  });
}

test('live progress changes in the collapsed strip without moving focus out of the composer', async ({ page }) => {
  const made = await seed();
  const state = { helpers: [helper('w-1', 'Build', '3/9 suites · 1m 20s · last output 4s ago')] };
  await mockHelpers(page, made.id, state);
  await open(page, made.id);
  await expect(toggle(page)).toContainText('3/9 suites');
  const composer = page.locator('#composer textarea:visible').first();
  await composer.focus();
  state.helpers[0].step = '4/9 suites · 2m 03s · last output 2s ago';
  await expect(toggle(page)).toContainText('4/9 suites');
  await expect(composer).toBeFocused();
  expect(await noHScroll(page)).toBe(true);
});

test('an active native lead shows command status without a live helper and clears it at settlement', async ({ page }) => {
  const made = await seed([]);
  let name;
  await ctx.patch(made.id, t => {
    const lead = t.sessions[0];
    name = lead.name;
    Object.assign(lead, { transport: 'native', ready: true, live: true, turn_ended: false, turn_started_at: ago(1) });
  });
  await page.route(url => url.pathname.endsWith('/' + made.id + '/helpers'), route =>
    route.fulfill({ json: { helpers: [], lead_step: { name, label: 'Running command · 45s · no output yet' } } }));
  await open(page, made.id);
  await expect(page.locator('#working-label')).toContainText('Running command');
  await expect(strip(page)).toBeHidden();
  await ctx.patch(made.id, t => { t.sessions[0].turn_ended = true; });
  await expect(page.locator('#working')).toBeHidden({ timeout: 10000 });
});

test('a lone launch-pending helper reads as waiting for launch confirmation', async ({ page }) => {
  const made = await seed(['w-1']);
  await mockHelpers(page, made.id, { helpers: [helper('w-1', 'Start the build', 'Waiting for launch confirmation', { state: 'not-started' })] });
  await open(page, made.id);
  await expect(page.locator('#helpers-summary')).toHaveText('1 waiting for launch confirmation');
  await expect(strip(page)).not.toHaveClass(/amber/);
});
