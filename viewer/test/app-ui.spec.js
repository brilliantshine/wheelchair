'use strict';

// The app pages' layout and Markdown in chat (docs/proposals/app-shell/design): three columns on
// a wide screen, one column at 390 px with no sideways scroll, the sticky thread header that
// keeps Archive in reach, and a lead message that renders Markdown without running anything.
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { closeViews, openPage, setupViews } = require('./helpers/app-views-setup.js');
const { archiveFixture } = require('./helpers/archive-confirm-fixture');

async function noSideScroll(page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const MARKDOWN = [
  'A paragraph with **bold**, *italic* and `inline code`.',
  '',
  '- first bullet',
  '- second bullet',
  '',
  '1. step one',
  '2. step two',
  '',
  '```',
  'tmux attach -t wc-x',
  '```',
  '',
  'See [the docs](https://example.com/docs) and [a page](/wheelchair/docs?x=1).',
  '',
  '<script>window.__pwned = 1</script>',
  '',
  '[bad link](javascript:window.__pwned=2) and [tabbed](java\tscript:window.__pwned=3)',
  '',
  '<img src=x onerror="window.__pwned=4">',
].join('\n');

test.describe('thread page layout', () => {
  let ctx;
  test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
  test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  test.afterAll(async () => { await ctx?.close(); });

  test('desktop: thread list, chat and the files column sit side by side', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' });
    const wt = await require('../../test-support/run-dir').makeTemp('wc-ui-');
    await require('node:fs/promises').mkdir(wt + '/docs/plans/dark', { recursive: true });
    await require('node:fs/promises').writeFile(wt + '/docs/plans/dark/PLAN.md', '# p');
    await ctx.patch(made.id, (t) => { t.title = 'Layout thread'; t.slug = 'dark'; t.worktree = wt; });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const list = page.locator('.col-list'); const chat = page.locator('.col-main'); const side = page.locator('.col-side');
    await expect(list.locator('li.row', { hasText: 'Layout thread' })).toBeVisible();
    await expect(chat.locator('#head h1')).toHaveText('Layout thread');
    await expect(side.locator('#new-form')).toHaveCount(0);
    await expect(list.locator('#new-toggle')).toHaveAttribute('href', '/wheelchair/app/new');
    await expect(side.locator('#files a', { hasText: 'PLAN.md' }).first()).toBeVisible();
    const [a, b, c] = await Promise.all([list.boundingBox(), chat.boundingBox(), side.boundingBox()]);
    expect(a.x + a.width).toBeLessThanOrEqual(b.x + 1);
    expect(b.x + b.width).toBeLessThanOrEqual(c.x + 1);
    expect(b.width).toBeGreaterThan(a.width);
    const [leftTab, rightTab] = await Promise.all([page.locator('#list-collapse').boundingBox(), page.locator('#side-collapse').boundingBox()]);
    expect(Math.abs(leftTab.x - (a.x + a.width + 4))).toBeLessThanOrEqual(1);
    expect(Math.abs(rightTab.x + rightTab.width - (c.x - 4))).toBeLessThanOrEqual(1);
    await page.locator('.col-list-resize').hover();
    await page.locator('#list-collapse').click();
    await expect(list).toBeHidden();
    await expect(list.locator('#new-toggle')).toBeHidden();
    await page.locator('.col-edge-list').hover();
    await page.locator('#list-collapse').click();
    await expect(list.locator('li.row', { hasText: 'Layout thread' })).toBeVisible();
    // The "+ New thread" link opens the New thread screen, and a project from an earlier thread can be started.
    await list.locator('#new-toggle').click();
    await expect(page).toHaveURL(/\/app\/new$/);
    await expect(page.locator('#nt-project option[value="/tmp/project"]')).toHaveCount(1);
    await expect(page.locator('#nt-go')).toBeEnabled();
    await noSideScroll(page);
  });

  test('phone: one column, the thread list behind the Threads tab', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#head h1')).toBeVisible();
    await expect(page.locator('.col-list')).toBeHidden();
    await expect(page.locator('.col-side')).toBeHidden();
    await expect(page.locator('.col-edge-list')).toBeHidden();
    await expect(page.locator('.col-edge-side')).toBeHidden();
    await expect(page.locator('#msg')).toBeVisible();
    await noSideScroll(page);
    await page.locator('#app-nav a', { hasText: 'Threads' }).click();
    await expect(page.locator('.col-list li.row')).toHaveCount(1);
    await expect(page.locator('.col-main')).toBeHidden();
    await expect(page.locator('#new-form')).toHaveCount(0);
    await page.locator('#new-toggle').click();
    await expect(page).toHaveURL(/\/app\/new$/);
    await expect(page.locator('#nt-project')).toBeVisible();
    await noSideScroll(page);
  });

  test('phone: composer text box aligns with attach and send buttons and centers its text', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const msg = page.locator('#msg');
    const attach = page.locator('#attach');
    const send = page.locator('#send');
    await expect(msg).toBeEnabled();

    const [mb, ab, sb] = await Promise.all([msg.boundingBox(), attach.boundingBox(), send.boundingBox()]);
    expect(Math.round(mb.height)).toBe(44);
    expect(Math.round(ab.height)).toBe(44);
    expect(Math.round(sb.height)).toBe(44);
    expect(Math.abs(mb.y - ab.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(mb.y - sb.y)).toBeLessThanOrEqual(1);

    const metrics = await msg.evaluate((el) => {
      const cs = getComputedStyle(el);
      const pt = parseFloat(cs.paddingTop);
      const pb = parseFloat(cs.paddingBottom);
      const bt = parseFloat(cs.borderTopWidth);
      const bb = parseFloat(cs.borderBottomWidth);
      const lh = parseFloat(cs.lineHeight);
      return { pt, pb, bt, bb, lh, h: el.getBoundingClientRect().height, r: cs.borderTopLeftRadius };
    });
    expect(metrics.pt).toBe(metrics.pb);
    expect(Math.round(metrics.h - metrics.bt - metrics.bb - metrics.pt - metrics.pb)).toBe(Math.round(metrics.lh));
    expect(await attach.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe(metrics.r);
    expect(await send.evaluate((el) => getComputedStyle(el).borderTopLeftRadius)).toBe(metrics.r);

    // Multi-line input grows the box while keeping the buttons aligned to its bottom edge.
    await msg.fill('line one\nline two\nline three');
    const [mb2, ab2, sb2] = await Promise.all([msg.boundingBox(), attach.boundingBox(), send.boundingBox()]);
    expect(mb2.height).toBeGreaterThan(44);
    expect(Math.abs((mb2.y + mb2.height) - (ab2.y + ab2.height))).toBeLessThanOrEqual(1);
    expect(Math.abs((mb2.y + mb2.height) - (sb2.y + sb2.height))).toBeLessThanOrEqual(1);

    // Clearing returns the box to 44px aligned with the buttons.
    await msg.fill('');
    const mb3 = await msg.boundingBox();
    expect(Math.round(mb3.height)).toBe(44);

    // Even with no messages, the composer sticks to the bottom of the phone viewport.
    const comp = await page.locator('#composer').boundingBox();
    expect(Math.abs((comp.y + comp.height) - 844)).toBeLessThanOrEqual(1);
    await noSideScroll(page);
  });

  test('desktop: composer grows upward to seven lines, then scrolls, and keeps the newest message in view', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const msg = page.locator('#msg');
    await expect(msg).toBeEnabled();
    // Room to scroll, so the page can move as the box grows.
    await page.evaluate(() => { document.querySelector('.chat-wrap').style.minHeight = '2000px'; });
    const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i + 1}`).join('\n');
    const fromBottom = () => page.evaluate(() => document.body.scrollHeight - window.innerHeight - window.scrollY);
    const lineHeight = await msg.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    const rest = await msg.boundingBox();

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    const bottom = rest.y + rest.height - (await page.evaluate(() => window.innerHeight));
    await msg.fill(lines(5));
    const five = await msg.boundingBox();
    expect(five.height).toBeGreaterThan(rest.height);
    expect(Math.abs(five.height - 5 * lineHeight)).toBeLessThanOrEqual(2);
    expect(Math.abs(five.y + five.height - 800 - bottom)).toBeLessThanOrEqual(1);
    expect(await fromBottom()).toBeLessThanOrEqual(2);

    await msg.fill(lines(7));
    const seven = await msg.boundingBox();
    expect(Math.abs(seven.height - 7 * lineHeight)).toBeLessThanOrEqual(1);
    await msg.fill(lines(12));
    expect(Math.abs((await msg.boundingBox()).height - seven.height)).toBeLessThanOrEqual(1);
    expect(await msg.evaluate((el) => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto')).toBe(true);
    // Typing on at the limit leaves the page where it is and keeps the line being typed in view.
    await msg.press('Control+End');
    await msg.press('Shift+Enter');
    await msg.pressSequentially('last line');
    expect(await fromBottom()).toBeLessThanOrEqual(2);
    await expect.poll(() => msg.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)).toBeLessThanOrEqual(lineHeight / 2);

    // Deleting back below the limit shrinks the box again.
    await msg.fill(lines(3));
    expect(Math.abs((await msg.boundingBox()).height - 3 * lineHeight)).toBeLessThanOrEqual(2);

    // Within the chat's follow distance of the bottom, the page follows the box and never falls behind.
    await msg.fill('');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight - window.innerHeight - 50));
    await msg.fill(lines(7));
    expect(await fromBottom()).toBeLessThanOrEqual(52);

    // Reading further up: the page stays put while the box changes size.
    await page.evaluate(() => window.scrollTo(0, 300));
    await msg.evaluate((el) => { el.value = ''; el.dispatchEvent(new Event('input')); });
    expect(Math.abs((await msg.boundingBox()).height - rest.height)).toBeLessThanOrEqual(1);
    expect(await page.evaluate(() => window.scrollY)).toBe(300);
  });

  test('desktop: threads bar starts slightly wider and resizes within bounds with the mouse', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const list = page.locator('.col-list');
    const handle = page.locator('.col-list-resize');
    await expect(list).toBeVisible();
    await expect(handle).toBeVisible();
    const initial = await list.boundingBox();
    expect(Math.round(initial.width)).toBe(310);

    // Drag wider from near the top (beside the sticky header) and near the bottom (beside the composer).
    const box = await handle.boundingBox();
    const headBox = await page.locator('#head').boundingBox();
    const compBox = await page.locator('#composer').boundingBox();
    const topY = headBox.y + headBox.height / 2;
    await page.mouse.move(box.x + box.width / 2, topY);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 40, topY, { steps: 4 });
    await page.mouse.up();
    expect(Math.round((await list.boundingBox()).width)).toBe(350);

    const boxMid = await handle.boundingBox();
    const botY = compBox.y + compBox.height / 2;
    await page.mouse.move(boxMid.x + boxMid.width / 2, botY);
    await page.mouse.down();
    await page.mouse.move(650, botY, { steps: 6 });
    await page.mouse.up();
    expect(Math.round((await list.boundingBox()).width)).toBe(400);

    // Width persists across reload, and narrowing the viewport clamps both width and ARIA values.
    await page.reload();
    await expect(list).toBeVisible();
    expect(Math.round((await list.boundingBox()).width)).toBe(400);
    await page.setViewportSize({ width: 1099, height: 800 });
    expect(Math.round((await list.boundingBox()).width)).toBe(320);
    await expect(handle).toHaveAttribute('aria-valuenow', '320');
    await expect(handle).toHaveAttribute('aria-valuemax', '320');
    await page.setViewportSize({ width: 1280, height: 800 });
    expect(Math.round((await list.boundingBox()).width)).toBe(400);
    await expect(handle).toHaveAttribute('aria-valuenow', '400');
    await expect(handle).toHaveAttribute('aria-valuemax', '400');

    // Drag narrower past the min clamp (240px).
    const box2 = await handle.boundingBox();
    await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
    await page.mouse.down();
    await page.mouse.move(100, box2.y + box2.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(Math.round((await list.boundingBox()).width)).toBe(240);

    // Collapse hides the handle; expanding restores the saved width.
    await handle.hover();
    await page.locator('#list-collapse').click();
    await expect(list).toBeHidden();
    await expect(handle).toBeHidden();
    await page.locator('.col-edge-list').hover();
    await page.locator('#list-collapse').click();
    await expect(handle).toBeVisible();
    expect(Math.round((await list.boundingBox()).width)).toBe(240);

    // Double-click resets to the default width.
    await handle.dblclick();
    expect(Math.round((await list.boundingBox()).width)).toBe(310);
    await noSideScroll(page);

    // Phone viewport hides the resize handle (no mobile changes).
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/threads`);
    await expect(page.locator('.col-list')).toBeVisible();
    await expect(page.locator('.col-list-resize')).toBeHidden();
    await noSideScroll(page);
  });

  test('desktop: edge tabs reveal on hover and keyboard focus', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const left = page.locator('#list-collapse'); const right = page.locator('#side-collapse');
    await page.mouse.move(600, 500);
    await expect(left).toHaveCSS('opacity', '0'); await expect(right).toHaveCSS('opacity', '0');
    for (const [edge, tab] of [[page.locator('.col-list-resize'), left], [page.locator('.col-side-resize').first(), right]]) {
      const source = await edge.count() ? edge : page.locator('.col-edge-side');
      const box = await tab.boundingBox(); const sourceBox = await source.boundingBox();
      await page.mouse.move(sourceBox.x + sourceBox.width / 2, box.y + box.height / 2);
      await expect(tab).toHaveCSS('opacity', '1');
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 8 });
      await expect(tab).toHaveCSS('opacity', '1'); await tab.click();
      await page.mouse.move(600, 500); await expect(tab).toHaveCSS('opacity', '0');
    }
    await page.locator('#app-nav a').last().focus();
    for (let i = 0; i < 30; i++) {
      await page.keyboard.press('Tab');
      if (!(await page.evaluate(() => document.activeElement.closest('#app-nav')))) break;
    }
    await expect(left).toBeFocused();
    expect(await left.evaluate(el => el.matches(':focus-visible'))).toBe(true);
    await expect(left).toHaveCSS('opacity', '1');
    await page.keyboard.press('Enter'); await expect(page.locator('.col-list')).toBeVisible();
    await page.keyboard.press('Space'); await expect(page.locator('.col-list')).toBeHidden();
  });

  test('desktop: resizing in the tab band suppresses the tab', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const handle = page.locator('.col-list-resize'); const tab = page.locator('#list-collapse');
    const box = await handle.boundingBox(); const tabBox = await tab.boundingBox();
    const y = tabBox.y + tabBox.height / 2;
    await page.mouse.move(box.x + box.width / 2, y); await expect(tab).toHaveCSS('opacity', '1');
    await page.mouse.down(); await expect(page.locator('body')).toHaveClass(/col-resizing/);
    await expect(tab).toHaveCSS('opacity', '0');
    await page.mouse.move(box.x + box.width / 2 + 50, y, { steps: 5 }); await page.mouse.up();
    expect(Math.round((await page.locator('.col-list').boundingBox()).width)).toBe(360);
  });

  test('desktop: collapsed tracks persist and restore width and ARIA across breakpoints', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' }); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const list = page.locator('.col-list'); const handle = page.locator('.col-list-resize');
    const box = await handle.boundingBox();
    await page.mouse.move(box.x + box.width / 2, 300); await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 50, 300); await page.mouse.up();
    expect(Math.round((await list.boundingBox()).width)).toBe(360);
    await handle.hover(); await page.locator('#list-collapse').click();
    await expect(list).toBeHidden(); await expect(handle).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('wheelchair.listCollapsed'))).toBe('1');
    await page.reload(); await expect(list).toBeHidden();
    await page.setViewportSize({ width: 1099, height: 800 }); await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('.col-edge-list').hover(); await page.locator('#list-collapse').click();
    await expect(list).toBeVisible(); expect(Math.round((await list.boundingBox()).width)).toBe(360);
    await expect(handle).toHaveAttribute('aria-valuenow', '360');
    await handle.hover(); await page.locator('#list-collapse').click();
    const sideHandle = page.locator('.col-side-resize');
    await (await sideHandle.count() ? sideHandle : page.locator('.col-edge-side')).hover();
    await page.locator('#side-collapse').click(); await expect(page.locator('.col-side')).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('wheelchair.sideCollapsed'))).toBe('1');
    await page.reload(); await expect(page.locator('.col-side')).toBeHidden(); await expect(list).toBeHidden();
    expect(Math.abs((await page.locator('.col-main').boundingBox()).width - 1280)).toBeLessThanOrEqual(1);
    await noSideScroll(page);
  });

  test('desktop: side track follows the custom width and breakpoint clamp', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' }); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('.shell').evaluate(el => el.style.setProperty('--side-w', '360px'));
    for (const [width, expected] of [[1280, 360], [1099, 320]]) {
      await page.setViewportSize({ width, height: 800 });
      for (let i = 0; i < 2; i++) {
        const side = await page.locator('.col-side').boundingBox(); const tab = await page.locator('#side-collapse').boundingBox();
        expect(Math.round(side.width)).toBe(expected);
        expect(Math.abs(tab.x + tab.width - (side.x - 4))).toBeLessThanOrEqual(1);
        const handle = page.locator('.col-side-resize');
        await (await handle.count() ? handle : page.locator('.col-edge-side')).hover();
        await page.locator('#side-collapse').click(); await expect(page.locator('.col-side')).toBeHidden();
        await page.locator('.col-edge-side').hover(); await page.locator('#side-collapse').click();
        await expect(page.locator('.col-side')).toBeVisible();
      }
    }
  });

  test('desktop: opening an aside temporarily restores collapsed Files', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' }); const now = new Date().toISOString();
    await ctx.timedTranscript(made.id, [['human', 'Hello', now], ['assistant', 'Words to discuss.', now]]);
    const aside = { id: 'a1', number: 1, anchor: { message_id: '', start: 0, end: 5, quote: 'Words' }, created_at: now, status: 'open', slot: 'standard', cli_id: 'cli', history: [], turn: null, failed: null };
    await page.route(isChatPoll, async route => {
      const { response, json } = await fetchUnconditionalChat(route);
      aside.anchor.message_id = json.items.find(item => item.type === 'assistant')?.id;
      json.asides = [aside]; await fulfillChatJson(route, response, json);
    });
    await page.route('**/api/threads/*/asides**', route => route.fulfill({ json: aside }));
    await page.evaluate(() => localStorage.setItem('wheelchair.sideCollapsed', '1'));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.aside-mark')).toBeVisible(); await page.locator('.aside-mark').click();
    await expect(page.locator('.col-side')).toBeVisible(); await expect(page.locator('.col-edge-side')).toBeHidden();
    await page.getByRole('button', { name: 'Close aside' }).click();
    await expect(page.locator('.col-side')).toBeHidden(); await expect(page.locator('.col-edge-side')).toBeVisible();
  });

  test('desktop: assistant popup remains usable with Files collapsed', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' });
    const status = await page.evaluate(async () => (await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) })).status);
    expect(status).toBe(200);
    await page.evaluate(() => localStorage.setItem('wheelchair.sideCollapsed', '1'));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.col-side')).toBeHidden(); await expect(page.locator('.wc-asst-float')).toBeVisible();
    await page.locator('.wc-asst-float').click(); await expect(page.locator('.wc-asst-panel')).toBeVisible();
  });

  test('desktop: project-lead expands across collapsed tracks, assistant keeps list visible and preserves preference', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const regular = await ctx.make({ cli: 'claude', title: 'Regular thread' });
    const lead = await ctx.make({ cli: 'claude', title: 'Project lead' });
    const assistant = await ctx.make({ cli: 'claude', title: 'Assistant' });
    await page.route(isChatPoll, async route => {
      const { response, json } = await fetchUnconditionalChat(route);
      if (json.thread.id === lead.id) json.thread.project_lead = true;
      if (json.thread.id === assistant.id) json.thread.assistant = true;
      await fulfillChatJson(route, response, json);
    });

    // Project lead: retains list collapse and reload checks.
    await page.evaluate(() => { localStorage.setItem('wheelchair.listCollapsed', '0'); localStorage.setItem('wheelchair.sideCollapsed', '1'); });
    await page.goto(`${ctx.server.url}/app/thread?id=${lead.id}`);
    await expect(page.locator('body')).toHaveClass(/assistant-thread/);
    await expect(page.locator('body')).not.toHaveClass(/personal-assistant-thread/);
    await expect(page.locator('.col-edge-side')).toBeHidden();
    await page.locator('.col-list-resize').hover(); await page.locator('#list-collapse').click();
    expect(Math.abs((await page.locator('.col-main').boundingBox()).width - 1280)).toBeLessThanOrEqual(1);
    await page.reload(); await expect(page.locator('body')).toHaveClass(/assistant-thread/);
    await expect(page.locator('.col-edge-side')).toBeHidden();
    expect(Math.abs((await page.locator('.col-main').boundingBox()).width - 1280)).toBeLessThanOrEqual(1);

    // Personal assistant: list stays visible and collapse control is hidden even with collapsed preference set,
    // including on initial paint from cached thread list.
    await page.evaluate((id) => {
      sessionStorage.setItem('wheelchair.threadList', JSON.stringify({ threads: [{ id, assistant: true }] }));
    }, assistant.id);
    await page.goto(`${ctx.server.url}/app/thread?id=${assistant.id}`);
    await expect(page.locator('body')).toHaveClass(/personal-assistant-thread/);
    await expect(page.locator('.col-list')).toBeVisible();
    await expect(page.locator('.col-edge-list')).toBeHidden();
    await expect(page.locator('#list-collapse')).toBeHidden();
    expect((await page.locator('.col-main').boundingBox()).width).toBeLessThan(1280);
    expect(await page.evaluate(() => localStorage.getItem('wheelchair.listCollapsed'))).toBe('1');

    // Returning to another thread restores the saved collapsed list state.
    await page.goto(`${ctx.server.url}/app/thread?id=${regular.id}`);
    await expect(page.locator('.col-list')).toBeHidden();
    await expect(page.locator('.col-edge-list')).toBeVisible();
  });

  test('desktop: files sidebar resizes within bounds with the mouse', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const side = page.locator('.col-side');
    const handle = page.locator('.col-side-resize');
    await expect(side).toBeVisible();
    await expect(handle).toBeVisible();
    const initial = await side.boundingBox();
    expect(Math.round(initial.width)).toBe(320);

    // Drag wider (left) from near the top (beside the sticky header) and near the bottom (beside the composer).
    const box = await handle.boundingBox();
    const headBox = await page.locator('#head').boundingBox();
    const compBox = await page.locator('#composer').boundingBox();
    const topY = headBox.y + headBox.height / 2;
    await page.mouse.move(box.x + box.width / 2, topY);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 50, topY, { steps: 4 });
    await page.mouse.up();
    expect(Math.round((await side.boundingBox()).width)).toBe(370);

    const boxMid = await handle.boundingBox();
    const botY = compBox.y + compBox.height / 2;
    await page.mouse.move(boxMid.x + boxMid.width / 2, botY);
    await page.mouse.down();
    await page.mouse.move(500, botY, { steps: 6 });
    await page.mouse.up();
    expect(Math.round((await side.boundingBox()).width)).toBe(400);

    // Width persists across reload, and narrowing the viewport clamps both width and ARIA values.
    await page.reload();
    await expect(side).toBeVisible();
    expect(Math.round((await side.boundingBox()).width)).toBe(400);
    await page.setViewportSize({ width: 1099, height: 800 });
    expect(Math.round((await side.boundingBox()).width)).toBe(320);
    await expect(handle).toHaveAttribute('aria-valuenow', '320');
    await expect(handle).toHaveAttribute('aria-valuemax', '320');
    await page.setViewportSize({ width: 1100, height: 800 });
    expect(Math.round((await side.boundingBox()).width)).toBe(400);
    await expect(handle).toHaveAttribute('aria-valuenow', '400');
    await expect(handle).toHaveAttribute('aria-valuemax', '400');

    // Even with both sidebars at max width on a 1100px window, the thread header controls stay clear of the right sidebar.
    await page.evaluate(() => { localStorage.setItem('wheelchair.listWidth', '400'); });
    await page.reload();
    await expect(side).toBeVisible();
    expect(Math.round((await page.locator('.col-list').boundingBox()).width)).toBe(400);
    expect(Math.round((await side.boundingBox()).width)).toBe(400);
    const sideBoxAt1100 = await side.boundingBox();
    const toggleBox = await page.locator('#head-menu-toggle').boundingBox();
    expect(toggleBox.x + toggleBox.width).toBeLessThanOrEqual(sideBoxAt1100.x + 1);
    await page.locator('#head-menu-toggle').click();
    const verifyBox = await page.locator('#head select#verification').boundingBox();
    expect(verifyBox.x + verifyBox.width).toBeLessThanOrEqual(sideBoxAt1100.x + 1);
    await page.evaluate(() => { localStorage.removeItem('wheelchair.listWidth'); });
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.reload();
    await expect(side).toBeVisible();

    // Drag narrower (right) past the min clamp (250px).
    const box2 = await handle.boundingBox();
    await page.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2);
    await page.mouse.down();
    await page.mouse.move(1220, box2.y + box2.height / 2, { steps: 6 });
    await page.mouse.up();
    expect(Math.round((await side.boundingBox()).width)).toBe(250);

    // Collapse hides the handle; reloading while collapsed and expanding restores both width and ARIA.
    await handle.hover();
    await page.locator('#side-collapse').click();
    await expect(handle).toBeHidden();
    await page.reload();
    await expect(handle).toBeHidden();
    await page.locator('.col-edge-side').hover();
    await page.locator('#side-collapse').click();
    await expect(handle).toBeVisible();
    expect(Math.round((await side.boundingBox()).width)).toBe(250);
    await expect(handle).toHaveAttribute('aria-valuenow', '250');

    // Double-click resets to the default width.
    await handle.dblclick();
    expect(Math.round((await side.boundingBox()).width)).toBe(320);
    await noSideScroll(page);

    // Phone viewport hides the resize handle.
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.locator('.col-side-resize')).toBeHidden();
    await noSideScroll(page);
  });
  for (const [width, sidebar] of [[900, 320], [1100, 400]]) {
    test(`desktop: the header fits the centre column left by ${sidebar}px sidebars at ${width}px`, { tag: '@firefox' }, async ({ page }) => {
      const fs = require('node:fs/promises'); const path = require('node:path');
      await page.setViewportSize({ width, height: 800 });
      const title = 'Move the less used header actions of a thread into one menu.';
      const made = await ctx.make({ cli: 'claude', title });
      const worktree = path.join(ctx.state, 'worktree'); const graphs = path.join(worktree, 'docs/plans/dark/graphs');
      await fs.mkdir(graphs, { recursive: true });
      await fs.writeFile(path.join(graphs, 'home.html'), '<h1>Mockup home</h1>');
      await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; t.title = title; });
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 260 });
      const aside = { id: 'a1', number: 1, anchor: { message_id: 'none', start: 0, end: 5, quote: 'Words' }, created_at: new Date().toISOString(), status: 'open', slot: 'standard', cli_id: 'cli', history: [], turn: null, failed: null };
      await page.route(isChatPoll, async (route) => {
        const { response, json } = await fetchUnconditionalChat(route);
        json.asides = [aside]; await fulfillChatJson(route, response, json);
      });
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      const chip = page.getByRole('button', { name: '1 asides open', exact: true });
      const mockups = page.locator('#head .gallery-shortcut:visible'); const toggle = page.locator('#head-menu-toggle');
      await expect(chip).toBeVisible(); await expect(mockups).toBeVisible(); await expect(toggle).toBeVisible();
      // At the default sidebar widths nothing is tightened or cut.
      expect(await page.locator('#head h1').evaluate((e) => getComputedStyle(e).fontSize)).toBe('16px');
      expect(await chip.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);
      expect(await page.locator('#head').evaluate((e) => getComputedStyle(e).paddingLeft)).toBe(width === 900 ? '16px' : '24px');

      for (const [selector, x] of [['.col-list-resize', sidebar + 80], ['.col-side-resize', width - sidebar - 80]]) {
        const box = await page.locator(selector).boundingBox();
        await page.mouse.move(box.x + box.width / 2, 400); await page.mouse.down();
        await page.mouse.move(x, 400, { steps: 6 }); await page.mouse.up();
      }
      expect(Math.round((await page.locator('.col-list').boundingBox()).width)).toBe(sidebar);
      expect(Math.round((await page.locator('.col-side').boundingBox()).width)).toBe(sidebar);

      const column = await page.locator('.col-main').boundingBox(); const right = column.x + column.width;
      const heading = page.locator('#head h1');
      await expect(heading).toHaveAttribute('title', title);
      const [block, h1, gallery, more, asides, head] = await Promise.all(
        [page.locator('#head .title-block'), heading, mockups, toggle, chip, page.locator('#head')].map((l) => l.boundingBox()));
      expect(h1.width, 'title width').toBeGreaterThanOrEqual(56);
      expect(head.height).toBeLessThanOrEqual(80);
      expect(block.x).toBeGreaterThanOrEqual(column.x);
      expect(gallery.x).toBeGreaterThanOrEqual(block.x + block.width);
      expect(more.x).toBeGreaterThanOrEqual(gallery.x + gallery.width);
      expect(asides.x).toBeGreaterThanOrEqual(more.x + more.width);
      expect(asides.x + asides.width).toBeLessThanOrEqual(right);
      for (const control of [gallery, more, asides]) expect(Math.abs(control.y + control.height / 2 - (head.y + head.height / 2))).toBeLessThan(6);
      expect(await mockups.evaluate((e) => e.scrollWidth - e.clientWidth), 'Mockups label cut').toBeLessThanOrEqual(0);
      expect(await page.locator('#head').evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(0);

      const inColumn = async (locator) => {
        await expect(locator).toBeVisible();
        const box = await locator.boundingBox();
        expect(box.x).toBeGreaterThanOrEqual(column.x);
        expect(box.x + box.width).toBeLessThanOrEqual(right);
      };
      await chip.click();
      await expect(page.locator('#head .aside-list-item')).toBeVisible();
      await inColumn(page.locator('#head .aside-list'));
      await toggle.click();
      await expect(page.locator('#head-menu')).toBeVisible(); await expect(page.locator('#head .aside-list')).toHaveCount(0);
      await inColumn(page.locator('#head-menu'));
      await expect(page.getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
      await toggle.click(); await expect(page.locator('#head-menu')).toBeHidden();
      await mockups.click();
      await expect(page.locator('#chat .gallery')).toBeInViewport();
      await noSideScroll(page);
    });
  }

  test('the thread header stays put with Archive in reach after a long chat', { tag: '@firefox' }, async ({ page }) => {
    for (const [width, height] of [[1280, 800], [390, 844]]) {
      await page.setViewportSize({ width, height });
      const made = await ctx.make({ cli: 'claude' });
      const lines = [];
      for (let i = 0; i < 60; i += 1) {
        lines.push([i % 2 ? 'assistant' : 'human', `message number ${i}`, new Date(Date.UTC(2030, 0, 1, 0, i)).toISOString()]);
      }
      await ctx.timedTranscript(made.id, lines);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(page.locator('#chat')).toContainText('message number 59');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      const archive = page.getByRole('button', { name: 'Archive', exact: true });
      const toggle = page.locator('#head-menu-toggle');
      await expect(toggle).toBeInViewport({ ratio: 1 });
      if (width < 900) expect((await page.locator('#head').boundingBox()).height).toBeLessThanOrEqual(90);
      else {
        await toggle.click();
        await expect(archive).toBeInViewport({ ratio: 1 });
        await toggle.click();
        await expect(archive).toBeHidden();
      }
      const nav = await page.locator('#app-nav').boundingBox();
      const head = await page.locator('#head').boundingBox();
      expect(Math.abs(head.y - (nav.y + nav.height))).toBeLessThan(2);
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.evaluate(() => window.scrollTo(0, 600));
      await expect(toggle).toBeInViewport({ ratio: 1 });
      await toggle.click();
      await expect(archive).toBeInViewport({ ratio: 1 });
      await expect(page.locator('#head a', { hasText: 'Agents' })).toHaveAttribute('href', `/wheelchair/app/agents?lead=${made.id}`);
      await expect(page.locator('#head a', { hasText: 'Open in terminal' })).toHaveAttribute(
        'href', `/wheelchair/app/terminal?name=${encodeURIComponent(ctx.lead(made.id).name)}&thread=${encodeURIComponent(made.id)}`);
      await archive.click();
      await expect(page.getByRole('button', { name: 'Confirm archive' })).toBeInViewport({ ratio: 1 });
      await noSideScroll(page);
    }
  });

  test('each lead message starts with the lead\'s initial and name, outside the message text', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => { t.lead_name = 'Beta'; });
    await ctx.timedTranscript(made.id, [
      ['human', 'hi', '2030-01-01T00:00:00.000Z'],
      ['assistant', 'First message.', '2030-01-01T00:01:00.000Z'],
      ['assistant', 'Second message.', '2030-01-01T00:02:00.000Z'],
    ]);
    await ctx.post(made.id, { kind: 'needs', title: 'Sign in', body: 'Codex is signed out.' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const bubbles = page.locator('#chat .bubble.assistant');
    await expect(bubbles).toHaveCount(2);
    const rows = page.locator('#chat > .lead-by');
    await expect(rows.first().locator('.lead-avatar')).toHaveText('B');
    await expect(rows.first().locator('.lead-by-name')).toHaveText('Beta');
    for (const b of await bubbles.all()) {
      expect(await b.evaluate((n) => n.previousElementSibling.className)).toBe('lead-by');
      await expect(b).not.toContainText('Beta');
    }
    // The card is older than the messages, so it comes first and gets its own row.
    await expect(rows).toHaveCount(3);
    expect(await page.locator('#chat > .card').evaluate((n) => n.previousElementSibling.className)).toBe('lead-by');

  });

  test('on a phone the ask button stays one line on the name row, clear of the avatar and the text', { tag: '@firefox' }, async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => { t.lead_name = 'Beta'; });
    await ctx.timedTranscript(made.id, [['human', 'hi', '2030-01-01T00:00:00.000Z'], ['assistant', 'OK.', '2030-01-01T00:01:00.000Z']]);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const short = page.locator('#chat .bubble.assistant');
    const ask = short.locator('.lead-aside-head');
    await expect(ask).toBeVisible();
    const a = await ask.boundingBox(); const text = await short.locator('p').boundingBox();
    const avatar = await page.locator('#chat .lead-avatar').boundingBox();
    expect(a.height).toBeLessThan(32);
    expect(a.y + a.height).toBeLessThanOrEqual(text.y);
    expect(a.x).toBeGreaterThan(avatar.x + avatar.width);
    await noSideScroll(page);
  });

  test('the lead\'s messages and card bodies render Markdown and stay inert', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.timedTranscript(made.id, [
      ['human', 'show me the formats', '2030-01-01T00:00:00.000Z'],
      ['assistant', MARKDOWN, '2030-01-01T00:01:00.000Z'],
    ]);
    await ctx.post(made.id, { kind: 'needs', title: 'Sign in', body: 'Codex is **signed out**. Run `codex login`.\n\n- on beelink' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const lead = page.locator('#chat .bubble.assistant');
    await expect(lead).toBeVisible();
    await expect(lead.locator('p', { hasText: 'A paragraph with' }).locator('strong')).toHaveText('bold');
    await expect(lead.locator('p em')).toHaveText('italic');
    await expect(lead.locator('p code').first()).toHaveText('inline code');
    await expect(lead.locator('ul li')).toHaveText(['first bullet', 'second bullet']);
    await expect(lead.locator('ol li')).toHaveText(['step one', 'step two']);
    await expect(lead.locator('pre code')).toHaveText('tmux attach -t wc-x');
    const link = lead.locator('a', { hasText: 'the docs' });
    await expect(link).toHaveAttribute('href', 'https://example.com/docs');
    await expect(link).toHaveAttribute('rel', /noopener/);
    await expect(lead.locator('a', { hasText: 'a page' })).toHaveAttribute('href', '/wheelchair/docs?x=1');
    // Untrusted text stays text: no script, no image, no javascript: link.
    await expect(lead).toContainText('<script>window.__pwned = 1</script>');
    await expect(lead).toContainText('<img src=x onerror="window.__pwned=4">');
    await expect(lead.locator('script, img')).toHaveCount(0);
    await expect(lead.locator('a[href^="javascript" i]')).toHaveCount(0);
    await expect(lead.locator('a', { hasText: 'bad link' })).toHaveCount(0);
    await expect(lead.locator('a', { hasText: 'tabbed' })).toHaveCount(0);
    await expect(lead).toContainText('bad link');
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    // Card body text too.
    const needs = page.locator('.card-needs');
    await expect(needs.locator('strong')).toHaveText('signed out');
    await expect(needs.locator('code')).toHaveText('codex login');
    await expect(needs.locator('li')).toHaveText('on beelink');
  });

  test('copies just the selected code block and reports clipboard errors', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      window.copiedCode = [];
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(text) {
            if (text === 'blocked') throw new Error('Clipboard denied');
            window.copiedCode.push(text);
          },
        },
      });
    });
    const code = '  <tag>&' + 'a'.repeat(200) + '\n\n    indented';
    const made = await ctx.make({ cli: 'claude' });
    await ctx.timedTranscript(made.id, [
      ['human', 'Show me two code blocks.', '2030-01-01T00:00:00.000Z'],
      ['assistant', ['Use `inline`.', '', '```sh', code, '```', '', '- Nested:', '  ~~~', '  blocked', '  ~~~'].join('\n'), '2030-01-01T00:01:00.000Z'],
    ]);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const reply = page.locator('#chat .bubble.assistant');
    const copy = reply.getByRole('button', { name: 'Copy', exact: true });
    await expect(copy).toHaveCount(2);
    const messageText = await reply.textContent();
    await copy.first().click();
    await expect(reply.getByRole('button', { name: 'Copied', exact: true })).toBeVisible();
    expect(await page.evaluate(() => window.copiedCode)).toEqual([code]);
    await reply.locator('li').getByRole('button', { name: 'Copy', exact: true }).click();
    await expect(reply.getByRole('button', { name: 'Copy failed', exact: true })).toBeVisible();
    expect(await reply.textContent()).toBe(messageText);
    expect(messageText).not.toContain('Copy');
    await noSideScroll(page);
  });
});

test.describe('Threads, Projects and Agents at phone width', () => {
  let context;
  test.beforeAll(async () => { context = await setupViews(); });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  test.afterAll(async () => { await closeViews(context); });
  test.use({ viewport: { width: 390, height: 844 } });

  for (const route of ['/app/projects', '/app/threads', '/app/agents']) {
    test(`${route} is one column with no sideways scroll`, async ({ page }) => {
      await openPage(page, context, route);
      await expect(page.locator('#app-nav .seg')).toBeVisible();
      await page.waitForTimeout(700);
      await noSideScroll(page);
    });
  }

  test('Projects: Needs you first, then all 9 stages stacked in order with compact empty stops', { tag: '@firefox' }, async ({ page }) => {
    await openPage(page, context, '/app/projects');
    await expect(page.locator('#needs .need')).toHaveCount(2);
    const needs = await page.locator('#needs').boundingBox();
    const stages = await page.locator('#groups').boundingBox();
    expect(needs.y).toBeLessThan(stages.y);

    const groups = page.locator('#groups .v-group');
    await expect(groups).toHaveCount(9);
    const expectedOrder = ['idea', 'planning', 'review', 'ready', 'building', 'verifying', 'verified', 'done', 'merged'];
    expect(await groups.evaluateAll(els => els.map(e => e.dataset.stage))).toEqual(expectedOrder);

    const boxes = await groups.evaluateAll(els => els.map(el => {
      const r = el.getBoundingClientRect();
      return { stage: el.dataset.stage, empty: el.classList.contains('empty'), hasList: Boolean(el.querySelector('.v-list')), x: r.x, y: r.y, width: r.width, height: r.height };
    }));
    for (let i = 1; i < boxes.length; i++) {
      expect(boxes[i].y).toBeGreaterThan(boxes[i - 1].y);
      expect(Math.abs(boxes[i].x - boxes[0].x)).toBeLessThan(2);
    }
    const readyStop = boxes.find(b => b.stage === 'ready');
    expect(readyStop.empty).toBe(true);
    expect(readyStop.hasList).toBe(false);
    expect(readyStop.height).toBeLessThan(boxes.find(b => b.stage === 'idea').height);
    await expect(page.locator('section[data-stage="ready"]')).toBeVisible();
    await expect(page.locator('#stages-overflow')).toBeHidden();

    await expect(page.locator('#all-projects-title')).toBeHidden();
    const actions = await page.locator('.proj-actions').boundingBox();
    const picker = await page.locator('.proj-picker').boundingBox();
    expect(actions.y + actions.height).toBeLessThanOrEqual(picker.y + 1);
    await noSideScroll(page);
  });

  test('Projects: crowded phone stage expands cleanly and uses normal page scroll within viewport', { tag: '@firefox' }, async ({ page }) => {
    const items = Array.from({ length: 8 }, (_, i) => ({
      id: `phone-b-${i + 1}`,
      project: '/tmp/proj-alpha',
      slug: `phone-build-${i + 1}`,
      status: 'building',
      label: 'Building',
    }));
    await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hub', hub: true, reachable: true, sessions: [] }] }));
    await page.route('**/api/threads*', r => r.fulfill({
      json: { threads: items.map(it => ({ id: it.id, machine: 'hub', project: it.project, slug: it.slug, title: it.slug, archived: false, sessions: [] })) },
    }));
    await page.route('**/api/features', r => r.fulfill({
      json: { idea: [], planning: [], review: [], ready: [], building: items, verifying: [], verified: [], done: [], merged: [], needs: [] },
    }));

    await openPage(page, context, '/app/projects');
    const bld = page.locator('section[data-stage="building"]');
    await expect(bld.locator('.feature')).toHaveCount(4);
    await bld.locator('.show-all-btn').click();
    await expect(bld.locator('.feature')).toHaveCount(8);

    await expect(page.locator('#stages-scroll')).toHaveCSS('overflow-x', 'visible');
    await noSideScroll(page);
    const pageMetrics = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(pageMetrics.scrollHeight).toBeGreaterThan(pageMetrics.innerHeight);
    await page.evaluate(() => window.scrollTo(0, 200));
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  });
});

test.describe('Projects and Agents at desktop width', () => {
  let context;
  test.beforeAll(async () => { context = await setupViews(); });
  test.afterAll(async () => { await closeViews(context); });
  test.use({ viewport: { width: 1440, height: 900 } });

  test('Projects: projects and machines in the sidebar, Done collapsed to a few', async ({ page }) => {
    await openPage(page, context, '/app/projects');
    await expect(page.locator('#side-projects .side-row', { hasText: 'All projects' })).toContainText('6');
    await expect(page.locator('#side-projects .side-row', { hasText: 'proj-alpha' })).toHaveCount(2);
    await expect(page.locator('#side-machines .side-row', { hasText: 'hub' })).toBeVisible();
    await expect(page.locator('#side-machines .side-row.down', { hasText: 'node-3' })).toBeVisible();
    await expect(page.locator('#app-nav .hubline')).toContainText('hub');
    await expect(page.locator('#app-nav .seg a', { hasText: 'Agents' }).locator('.count')).toHaveText(/\d+/);
    await expect(page.locator('#app-nav .needs-count')).toContainText('2');
    // The browser tab carries the same count and a dot on the icon.
    await expect(page).toHaveTitle('(2) Projects');
    expect(await page.locator('link[rel="icon"]').getAttribute('href')).toContain('e5484d');
    // A page title that itself starts with a number in brackets is kept whole.
    await page.evaluate(() => { document.title = '(7) Release notes'; });
    await expect(page).toHaveTitle('(2) (7) Release notes');
    // A page that renames itself to exactly the counted form keeps that name, and an unusual
    // space in a title does not make the prefix repeat.
    await page.evaluate(() => { document.title = '(2) Release notes'; });
    await expect(page).toHaveTitle('(2) (2) Release notes');
    await page.evaluate(() => { document.title = 'Release\u00a0notes'; });
    await page.waitForTimeout(200);
    expect(await page.title()).toBe('(2) Release\u00a0notes');
    await noSideScroll(page);
  });

  test('Projects: All projects and project titles sit in line with creation buttons on desktop', { tag: '@firefox' }, async ({ page }) => {
    await openPage(page, context, '/app/projects');
    const allTitle = page.locator('#all-projects-title');
    const newBtn = page.locator('#new-project-link');
    const multiBtn = page.locator('#new-multi');
    await expect(allTitle).toBeVisible();
    await expect(allTitle).toHaveText('All projects');
    await expect(page.locator('#project-head')).toBeHidden();
    const allBox = await allTitle.boundingBox();
    const newBox = await newBtn.boundingBox();
    const multiBox = await multiBtn.boundingBox();
    expect(Math.abs(allBox.y - newBox.y)).toBeLessThan(12);
    expect(Math.abs(allBox.y - multiBox.y)).toBeLessThan(12);
    expect(allBox.x + allBox.width).toBeLessThanOrEqual(newBox.x);

    await page.locator('#side-projects .side-row', { hasText: 'proj-alpha' }).first().click();
    await expect(allTitle).toBeHidden();
    const projName = page.locator('#project-name');
    await expect(projName).toBeVisible();
    await expect(projName).toHaveText('proj-alpha');
    const nameBox = await projName.boundingBox();
    const newBoxAfter = await newBtn.boundingBox();
    expect(Math.abs(nameBox.y - newBoxAfter.y)).toBeLessThan(12);
    expect(nameBox.x + nameBox.width).toBeLessThanOrEqual(newBoxAfter.x);
    await noSideScroll(page);

    // Narrow desktop with background-active padding: tabs stay inside the tab strip and project header.
    await page.setViewportSize({ width: 601, height: 900 });
    await page.evaluate(() => document.documentElement.classList.add('background-active'));
    const headBox = await page.locator('#project-head').boundingBox();
    const tabsBox = await page.locator('.proj-tabs').boundingBox();
    const settingsTab = await page.locator('#tab-settings').boundingBox();
    expect(settingsTab.x + settingsTab.width).toBeLessThanOrEqual(tabsBox.x + tabsBox.width + 1);
    expect(settingsTab.x + settingsTab.width).toBeLessThanOrEqual(headBox.x + headBox.width + 1);
    await noSideScroll(page);
  });

  test('Agents: no attach command and unreachable banner', async ({ page }) => {
    await openPage(page, context, '/app/agents');
    await expect(page.locator('body')).not.toContainText('tmux');
    await expect(page.locator('#unreachable')).toContainText('node-3 unreachable');
    await noSideScroll(page);
  });
});

test.describe('Projects sidebar collapse', () => {
  let context;
  test.beforeAll(async () => { context = await setupViews(); });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  test.afterAll(async () => { await closeViews(context); });
  test.use({ viewport: { width: 1280, height: 800 } });

  test('first-load open, divider hover (scrollable and non-scrollable), outer edge, keyboard Tab/Enter/Space, labels and focus order', { tag: '@firefox' }, async ({ page }) => {
    await openPage(page, context, '/app/projects');
    const side = page.locator('#home-side');
    const edge = page.locator('.home-edge');
    const tab = page.locator('#home-side-collapse');

    await expect(side).toBeVisible();
    await expect(tab).toHaveAttribute('aria-controls', 'home-side');
    await expect(tab).toHaveAttribute('aria-expanded', 'true');
    await expect(tab).toHaveAttribute('aria-label', 'Hide the projects and machines sidebar');
    await expect(tab).toHaveAttribute('title', 'Hide the projects and machines sidebar');
    expect(await tab.evaluate(el => Boolean(el.closest('#home-side')))).toBe(false);

    await page.mouse.move(600, 500);
    await expect(tab).toHaveCSS('opacity', '0');

    // Hover at the real divider (non-scrollable height).
    const sideBox = await side.boundingBox();
    const tabBox = await tab.boundingBox();
    await page.mouse.move(sideBox.x + sideBox.width, tabBox.y + tabBox.height / 2);
    await expect(tab).toHaveCSS('opacity', '1');
    expect(Math.abs(tabBox.x - (sideBox.x + sideBox.width + 4))).toBeLessThanOrEqual(1);

    // Scrollable page: divider hover still reveals the tab at the divider.
    await page.setViewportSize({ width: 1280, height: 340 });
    await page.mouse.move(600, 200);
    await expect(tab).toHaveCSS('opacity', '0');
    const scrollInfo = await page.evaluate(() => ({
      scrollHeight: document.documentElement.scrollHeight,
      innerHeight: window.innerHeight,
    }));
    expect(scrollInfo.scrollHeight).toBeGreaterThan(scrollInfo.innerHeight);
    const sideBoxScroll = await side.boundingBox();
    const tabBoxScroll = await tab.boundingBox();
    await page.mouse.move(sideBoxScroll.x + sideBoxScroll.width, tabBoxScroll.y + tabBoxScroll.height / 2);
    await expect(tab).toHaveCSS('opacity', '1');

    await page.setViewportSize({ width: 1280, height: 800 });
    await page.mouse.move(tabBox.x + tabBox.width / 2, tabBox.y + tabBox.height / 2, { steps: 6 });
    await tab.click();
    await expect(side).toBeHidden();
    await expect(tab).toHaveAttribute('aria-expanded', 'false');
    await expect(tab).toHaveAttribute('aria-label', 'Show the projects and machines sidebar');
    await expect(tab).toHaveAttribute('title', 'Show the projects and machines sidebar');
    await expect(edge).toHaveClass(/is-collapsed/);

    // Move away, then hover at the outer left edge.
    await page.mouse.move(600, 500);
    await expect(tab).toHaveCSS('opacity', '0');
    await page.mouse.move(4, tabBox.y + tabBox.height / 2);
    await expect(tab).toHaveCSS('opacity', '1');

    // Keyboard Tab focus indicator, hidden pane out of focus order, Enter and Space.
    await page.locator('#app-nav a').last().focus();
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      if (!(await page.evaluate(() => document.activeElement.closest('#app-nav')))) break;
    }
    await expect(tab).toBeFocused();
    expect(await tab.evaluate(el => el.matches(':focus-visible'))).toBe(true);
    expect(await tab.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await expect(tab).toHaveCSS('opacity', '1');

    // Next Tab skips the hidden #home-side and lands inside .home-main.
    await page.keyboard.press('Tab');
    expect(await page.evaluate(() => ({
      inSide: Boolean(document.activeElement.closest('#home-side')),
      inMain: Boolean(document.activeElement.closest('.home-main')),
    }))).toEqual({ inSide: false, inMain: true });

    await tab.focus();
    await page.keyboard.press('Enter');
    await expect(side).toBeVisible();
    await expect(tab).toHaveAttribute('aria-expanded', 'true');
    await page.keyboard.press('Space');
    await expect(side).toBeHidden();
    await expect(tab).toHaveAttribute('aria-expanded', 'false');
  });

  test('preserves All projects, selected project, Work/Board/Settings URL/state, wider main, and reload/navigation persistence', { tag: '@firefox' }, async ({ page }) => {
    await openPage(page, context, '/app/projects');
    const side = page.locator('#home-side');
    const main = page.locator('.home-main');
    const tab = page.locator('#home-side-collapse');

    const openMainWidth = (await main.boundingBox()).width;
    await expect(page.locator('#all-projects-title')).toBeVisible();
    await page.locator('.home-edge').hover();
    await tab.click();
    await expect(side).toBeHidden();
    await expect(page.locator('#all-projects-title')).toBeVisible();
    const closedMainWidth = (await main.boundingBox()).width;
    expect(closedMainWidth - openMainWidth).toBeGreaterThan(200);

    // Reopen, pick a project, and check Work / Board / Settings through toggle.
    await page.locator('.home-edge').hover();
    await tab.click();
    await expect(side).toBeVisible();
    await page.locator('#side-projects .side-row', { hasText: 'proj-alpha' }).first().click();
    await expect(page.locator('#project-name')).toHaveText('proj-alpha');

    // Work tab -> collapse -> still Work and proj-alpha.
    await page.locator('.home-edge').hover();
    await tab.click();
    await expect(side).toBeHidden();
    await expect(page.locator('#panel-work')).toBeVisible();
    await expect(page.locator('#project-name')).toHaveText('proj-alpha');
    const workUrl = page.url();
    expect(workUrl).toContain('project=');

    // Board tab while collapsed -> expand -> still Board and proj-alpha.
    await page.locator('#tab-board').click();
    await expect(page.locator('#panel-board')).toBeVisible();
    expect(page.url()).toContain('tab=board');
    await page.locator('.home-edge').hover();
    await tab.click();
    await expect(side).toBeVisible();
    await expect(page.locator('#panel-board')).toBeVisible();
    await expect(page.locator('#project-name')).toHaveText('proj-alpha');

    // Settings tab -> collapse -> reload -> still collapsed, Settings, proj-alpha.
    await page.locator('#tab-settings').click();
    await expect(page.locator('#panel-settings')).toBeVisible();
    expect(page.url()).toContain('tab=settings');
    await page.locator('.home-edge').hover();
    await tab.click();
    await expect(side).toBeHidden();
    expect(await page.evaluate(() => ({
      proj: localStorage.getItem('wheelchair.projects.sideCollapsed'),
      tList: localStorage.getItem('wheelchair.listCollapsed'),
      tSide: localStorage.getItem('wheelchair.sideCollapsed'),
    }))).toEqual({ proj: '1', tList: null, tSide: null });

    await page.reload();
    await expect(side).toBeHidden();
    await expect(tab).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#project-name')).toHaveText('proj-alpha');
    await expect(page.locator('#panel-settings')).toBeVisible();

    // Navigate away and back: preference persists.
    await page.goto(`${context.server.url}/app/threads`);
    await page.goto(`${context.server.url}/app/projects`);
    await expect(side).toBeHidden();
    await expect(tab).toHaveAttribute('aria-expanded', 'false');
  });

  test('ignores desktop preference below 900px while retaining it across 900/899 and 601/600', async ({ page }) => {
    await openPage(page, context, '/app/projects');
    const side = page.locator('#home-side');
    const edge = page.locator('.home-edge');
    const tab = page.locator('#home-side-collapse');

    await page.locator('.home-edge').hover();
    await tab.click();
    await expect(side).toBeHidden();
    expect(await page.evaluate(() => localStorage.getItem('wheelchair.projects.sideCollapsed'))).toBe('1');

    // 900px: desktop collapse active.
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(edge).toBeVisible();
    await expect(side).toBeHidden();

    // 899px: narrow stacked layout, edge hidden, sidebar visible, preference retained.
    await page.setViewportSize({ width: 899, height: 800 });
    await expect(edge).toBeHidden();
    await expect(side).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('wheelchair.projects.sideCollapsed'))).toBe('1');

    // 601px: still narrow stacked layout with sidebar visible.
    await page.setViewportSize({ width: 601, height: 800 });
    await expect(edge).toBeHidden();
    await expect(side).toBeVisible();

    // 600px: phone layout, sidebar hidden and project picker shown.
    await page.setViewportSize({ width: 600, height: 800 });
    await expect(edge).toBeHidden();
    await expect(side).toBeHidden();
    await expect(page.locator('#project-picker')).toBeVisible();

    // Return to 900px: saved collapsed preference is still active.
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(edge).toBeVisible();
    await expect(side).toBeHidden();
    await noSideScroll(page);
  });

  test('supports wide touch reveal, reduced motion, and storage-denial fallback', async ({ browser }) => {
    // Wide touch reveal + reduced motion.
    const touchCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
    try {
      const page = await touchCtx.newPage();
      await openPage(page, context, '/app/projects');
      const edge = page.locator('.home-edge');
      const tab = page.locator('#home-side-collapse');

      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await tab.evaluate(el => getComputedStyle(el).transitionDuration)).toMatch(/^0s$/);

      // Simulate touch tap on the edge strip outside the button itself.
      await edge.evaluate((el) => {
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
      });
      await expect(edge).toHaveClass(/touch-reveal/);
      await expect(tab).toHaveCSS('opacity', '1');

      // Tapping outside clears touch-reveal.
      await page.locator('.home-main').evaluate((el) => {
        el.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true }));
      });
      await expect(edge).not.toHaveClass(/touch-reveal/);

      // Verify wide no-hover CSS rule is present in app.css.
      const hasHoverNoneRule = await page.evaluate(() => {
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules) {
              if (rule.conditionText && rule.conditionText.includes('min-width: 900px') && rule.conditionText.includes('hover: none')) {
                return true;
              }
            }
          } catch (e) { /* cross-origin */ }
        }
        return false;
      });
      expect(hasHoverNoneRule).toBe(true);
    } finally {
      await touchCtx.close();
    }

    // Storage-denial fallback for the current visit.
    const noStorageCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      const page = await noStorageCtx.newPage();
      await page.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', {
          configurable: true,
          get() { throw new DOMException('Storage blocked', 'SecurityError'); },
        });
      });
      await openPage(page, context, '/app/projects');
      const side = page.locator('#home-side');
      const tab = page.locator('#home-side-collapse');
      await expect(side).toBeVisible();
      await page.locator('.home-edge').hover();
      await tab.click();
      await expect(side).toBeHidden();
      await expect(tab).toHaveAttribute('aria-expanded', 'false');
      await page.locator('.home-edge').hover();
      await tab.click();
      await expect(side).toBeVisible();
      await expect(tab).toHaveAttribute('aria-expanded', 'true');
    } finally {
      await noStorageCtx.close();
    }
  });
});


// Archive waits cover a hub round trip plus polls: allow for a busy machine.
const slow = expect.configure({ timeout: 15000 });
// Confirmed Archive and the thread list: the row leaves the active view at the receipt, stale list reads cannot
// bring it back, and it opens from the Archived view with its cleanup status.
test.describe('confirmed Archive and the thread list', () => {
  let ctx;
  test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
  test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); await page.setViewportSize({ width: 1280, height: 800 }); });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
  test.afterAll(async () => { await ctx?.close(); });

  test('the row moves to Archived at the receipt and stale list reads do not restore it', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude', title: 'Archive nav thread' });
    const other = await ctx.make({ cli: 'claude', title: 'Stays active' });
    await ctx.patch(made.id, (t) => { t._archive_incarnation = 'inc-1'; });
    // The hub behind the world never learns of this Archive, so every list read is a stale one.
    const hub = await archiveFixture(page, made.id, { fields: { archive_warnings: ['1 queued message will stop sending.'] } });
    let listReads = 0; await page.route((url) => new URL(url).pathname.endsWith('/api/threads') && new URL(url).searchParams.get('view') === 'list', async (route) => { listReads++; await route.continue(); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const rows = page.locator('.col-list li.row');
    await slow(rows.filter({ hasText: 'Archive nav thread' })).toBeVisible();
    await slow(rows.filter({ hasText: 'Stays active' })).toBeVisible();
    await page.locator('#head-menu-toggle').click();
    await page.locator('#head-menu').getByRole('button', { name: 'Archive', exact: true }).click();
    await slow(page.locator('#head-menu .archive-warnings li')).toHaveText(['1 queued message will stop sending.']);
    await page.locator('#head-menu').getByRole('button', { name: 'Confirm archive' }).click();
    await slow(page.locator('#head .badge', { hasText: 'archived' })).toBeVisible();
    await slow(rows.filter({ hasText: 'Archive nav thread' })).toHaveCount(0);
    await slow(rows.filter({ hasText: 'Stays active' })).toBeVisible();
    const cached = await page.evaluate((threadId) => {
      const [row] = window.WCArchiveFloor.applyList([{ id: threadId, archive_incarnation: 'earlier', archived: false }], undefined, undefined, false);
      return { archived: row.archived, incarnation: window.WCArchiveFloor.get(threadId)?.incarnation };
    }, made.id);
    slow(cached).toEqual({ archived: true, incarnation: 'inc-1' });
    // Several list polls later (all stale) the row is still gone from the active view.
    const reads = listReads; await slow.poll(() => listReads, { timeout: 20000 }).toBeGreaterThan(reads + 1);
    await slow(rows.filter({ hasText: 'Archive nav thread' })).toHaveCount(0);
    // Archived view: the row is there, opens the thread, and a reload keeps the cleanup status.
    await page.getByRole('button', { name: 'Archived', exact: true }).click();
    await slow(rows.filter({ hasText: 'Archive nav thread' })).toBeVisible();
    await slow(rows.filter({ hasText: 'Stays active' })).toHaveCount(0);
    await slow(rows.filter({ hasText: 'Archive nav thread' }).locator('.badge', { hasText: 'archived' })).toBeVisible();
    await page.reload();
    await slow(page.locator('#head .archive-status[data-phase="pending"]')).toBeVisible();
    await slow(page.locator('.col-list li.row', { hasText: 'Archive nav thread' })).toBeVisible();
    await page.getByRole('button', { name: /Back to threads/ }).click();
    await slow(page.locator('.col-list li.row', { hasText: 'Archive nav thread' })).toHaveCount(0);
    await slow(page.locator('.col-list li.row', { hasText: 'Stays active' })).toBeVisible();
    slow(hub.posts).toHaveLength(1); slow(other.id).not.toBe(made.id);
  });

  test('a list read that agrees does not end the floor: a later list the hub answered before the confirmation cannot bring the row back', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude', title: 'Agreed thread' });
    await ctx.make({ cli: 'claude', title: 'Stays active' });
    await ctx.patch(made.id, (t) => { t._archive_incarnation = 'inc-1'; });
    await archiveFixture(page, made.id);
    let before = null, replay = false, reads = 0;
    await page.route((url) => new URL(url).pathname.endsWith('/api/threads') && new URL(url).searchParams.get('view') === 'list', async (route) => {
      const response = await route.fetch(); const json = await response.json(); reads++;
      before ||= JSON.parse(JSON.stringify(json));
      const headers = { ...response.headers() }; delete headers['content-length']; delete headers['content-encoding']; delete headers.etag;
      await route.fulfill({ status: response.status(), headers, json: replay ? before : json });
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const rows = page.locator('.col-list li.row');
    await slow(rows.filter({ hasText: 'Agreed thread' })).toBeVisible();
    await page.locator('#head-menu-toggle').click();
    await page.locator('#head-menu').getByRole('button', { name: 'Archive', exact: true }).click();
    await page.locator('#head-menu').getByRole('button', { name: 'Confirm archive' }).click();
    await slow(rows.filter({ hasText: 'Agreed thread' })).toHaveCount(0);
    // The hub's own list now agrees: the row is in the Archived view.
    await ctx.patch(made.id, (t) => { t.archived = true; });
    await page.getByRole('button', { name: 'Archived', exact: true }).click();
    await slow(rows.filter({ hasText: 'Agreed thread' }).locator('.badge', { hasText: 'archived' })).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: /Back to threads/ }).click();
    // Then lists from before the confirmation arrive again (the thread unarchived in them): the row stays out of the active view.
    replay = true; const seen = reads;
    await slow.poll(() => reads, { timeout: 30000 }).toBeGreaterThan(seen + 1);
    await slow(rows.filter({ hasText: 'Agreed thread' })).toHaveCount(0);
    await slow(rows.filter({ hasText: 'Stays active' })).toBeVisible();
    // The page's cached list (what the next page load draws first) did not bring it back either.
    slow(await page.evaluate(() => JSON.parse(sessionStorage.getItem('wheelchair.threadList')).threads.filter((t) => t.title === 'Agreed thread').map((t) => t.archived))).toEqual([true]);
  });

  test('a reopened thread (new incarnation) is not held archived by an old receipt', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude', title: 'Reopened thread' });
    await ctx.patch(made.id, (t) => { t._archive_incarnation = 'inc-1'; });
    const hub = await archiveFixture(page, made.id);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('#head-menu-toggle').click();
    await page.locator('#head-menu').getByRole('button', { name: 'Archive', exact: true }).click();
    await page.locator('#head-menu').getByRole('button', { name: 'Confirm archive' }).click();
    await slow(page.locator('#head .badge', { hasText: 'archived' })).toBeVisible();
    // The thread is reopened elsewhere: a new incarnation and not archived.
    await ctx.patch(made.id, (t) => { t._archive_incarnation = 'inc-2'; });
    Object.assign(hub.fields, { archived: false, archive_status: null, archive_incarnation: 'inc-2' });
    await slow(page.locator('#head .badge', { hasText: 'archived' })).toHaveCount(0, { timeout: 15000 });
    await slow(page.locator('.col-list li.row', { hasText: 'Reopened thread' })).toBeVisible();
    await page.locator('#head-menu-toggle').click();
    await slow(page.locator('#head-menu').getByRole('button', { name: 'Archive', exact: true })).toBeVisible();
  });
});
