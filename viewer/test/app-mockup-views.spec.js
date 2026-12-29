'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterAll(async () => { await ctx?.close(); });

test('a card preview is an inert picture that opens its screen', { tag: '@firefox' }, async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), '<a href="https://example.com">Inside link</a>');
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 844 });
  ctx.machine.uploadsDir = path.join(ctx.state, 'uploads');
  const uploads = path.join(ctx.machine.uploadsDir, made.id);
  await fs.mkdir(uploads, { recursive: true });
  const image = path.join(uploads, 'built.png');
  await fs.writeFile(image, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));
  await ctx.post(made.id, { kind: 'image', path: image, title: 'Legacy image', mockup: { graph: 'home', width: 390, height: 844 } });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const card = page.locator('.card-diagram');
  const frame = card.locator('iframe');
  await expect(frame).toHaveAttribute('tabindex', '-1');
  await expect(frame).toHaveCSS('pointer-events', 'none');
  await expect(card.locator('.mockup-preview-link')).toHaveAttribute('tabindex', '-1');
  await card.locator('.mockup-preview-link').click({ position: { x: 10, y: 10 } });
  await expect(page.locator('.mo-dialog')).toBeVisible();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Inside link')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.mo-dialog')).toHaveCount(0);
  const next = page.locator('.gallery-actions a.btn');
  await next.focus();
  await page.keyboard.press('Shift+Tab');
  const before = page.locator(':focus');
  await expect(before).not.toHaveClass(/mockup-preview-link/);
  await page.keyboard.press('Tab');
  await expect(next).toBeFocused();
  const preview = card.locator('.mockup-preview-link');
  for (const options of [{ modifiers: ['Control'] }, { button: 'middle' }]) {
    const opened = page.context().waitForEvent('page');
    await preview.click(options);
    const picture = await opened;
    await picture.waitForLoadState();
    await expect(picture).toHaveURL(/\/app\/picture\?/, { timeout: 15000 });
    await picture.close();
  }
  for (const modifier of ['shiftKey', 'metaKey']) {
    const allowed = await preview.evaluate((node, key) => { let allowed; node.addEventListener('click', (event) => { allowed = !event.defaultPrevented; event.preventDefault(); }, { once: true }); node.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, [key]: true })); return allowed; }, modifier);
    expect(allowed).toBe(true);
  }
  const legacy = page.locator('.card-image .image-half').last();
  await legacy.locator('.mockup-preview-link').click();
  await expect(page.frameLocator('.mo-dialog iframe').getByText('Inside link')).toBeVisible();
  await page.keyboard.press('Escape');
  for (const box of [card.locator('.mockup-box'), legacy.locator('.mockup-box')]) {
    const colours = await box.evaluate((node) => { const probe = document.createElement('div'); probe.style.borderColor = 'color-mix(in srgb, var(--dim) 60%, var(--panel-3))'; node.append(probe); const values = [getComputedStyle(node).borderColor, getComputedStyle(probe).borderColor]; probe.remove(); return values; });
    expect(colours[0]).toBe(colours[1]);
  }
  await page.locator('.gallery-actions .spot-btn').click();
  const layer = card.locator('.spot-layer');
  await layer.click();
  await expect(card.locator('.spot-pin')).toBeVisible();
  await layer.evaluate((node) => node.scrollIntoView({ block: 'center' }));
  const bounds = await layer.boundingBox();
  await page.mouse.move(bounds.x + bounds.width / 2 - 30, bounds.y + bounds.height / 2 - 30);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width / 2 + 30, bounds.y + bounds.height / 2 + 30, { steps: 4 });
  await page.mouse.up();
  await expect(card.locator('.spot-rect')).toBeVisible();
  await expect(page.locator('.mo-dialog')).toHaveCount(0);
});

test.describe('approval and themed stages', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('approval controls and unavailable screens follow the theme', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 1100 });
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'worktree');
    const dir = path.join(worktree, 'docs/plans/dark/graphs');
    await fs.mkdir(dir, { recursive: true });
    const mockup = '<body style="margin:0;padding:28px;background:#21183b;color:white;font:20px sans-serif"><b>◐ Lumen</b><h1>Your evening,<br>made calmer.</h1><div style="height:280px;border-radius:15px;background:#8173ae"></div><p>Tonight’s routine</p><p>Wind down · 20 min</p></body>';
    await fs.writeFile(path.join(dir, 'home.html'), mockup);
    await fs.writeFile(path.join(dir, 'other.html'), '<h1>Second screen</h1>');
    await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
    const screen = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home', format: 'mockup', width: 390, height: 844 });
    const other = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'other', title: 'Second', format: 'mockup', width: 390, height: 844 });
    await ctx.patch(made.id, (t) => {
      t.gallery = { versions: [{ id: 'v1', origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: [screen.id, other.id] }], current: 'v1', publications: {}, recoveries: {}, warning: null };
      t.cards.push({ id: 'q-approve', kind: 'question', question: 'Approve?', progress: 'Agree the mockups', options: [{ id: 'swap', label: 'Swap a screen' }, { id: 'revise', label: 'Revise' }, { id: 'approve', label: 'Approve these mockups' }], leaning: 'approve', at: new Date().toISOString(), answered: false });
    });
    const uploads = path.join(ctx.state, 'uploads', made.id);
    ctx.machine.uploadsDir = path.join(ctx.state, 'uploads');
    await fs.mkdir(uploads, { recursive: true });
    const image = path.join(uploads, 'built.png');
    const capture = await page.context().newPage();
    await capture.setViewportSize({ width: 390, height: 844 });
    await capture.setContent(mockup);
    await capture.screenshot({ path: image });
    await capture.close();
    const built = await ctx.post(made.id, { kind: 'image', path: image, title: 'Built screen' });
    await ctx.post(made.id, { kind: 'image', path: image, title: 'Legacy image', mockup: { graph: 'home', width: 390, height: 844 } });
    const entry = { id: 'e1', name: 'Home', status: 'matches', built: { card: built, width: 390, height: 844, availability: 'available' }, mockup: { member: screen.id, file: 'docs/plans/dark/graphs/home.html', width: 390, height: 844, availability: 'available' } };
    let withdrawn = false;
    await page.route((url) => url.pathname.endsWith(`/api/threads/${made.id}/chat`), async (route) => {
      const headers = { ...route.request().headers() };
      delete headers['if-none-match'];
      const response = await route.fetch({ headers });
      const json = await response.json();
      if (json.page?.rows) {
        json.page.rows.push({ key: 'mockup:r1', mockup_reply: { id: 'r1', version_id: 'v1', members: [screen.id, other.id, 'missing'], caption: 'Here are the screens.', notes: {}, change: 'added' } });
        json.page.rows.push({ key: 'comparison:group', comparison: { id: 'group', byline: 'Verifier', summary: 'Comparison', entries: [entry] }, at: new Date().toISOString() });
      }
      for (const card of [...Object.values(json.card_bodies || {}), ...(json.cards || [])]) {
        if (card.id === 'q-approve') card.mockup_approval = { id: 'ag-1', version_id: 'v1', members: [screen.id, other.id, 'missing'], state: withdrawn ? 'withdrawn' : 'pending' };
      }
      await route.fulfill({ response, json });
    });
    await page.route('**/files/**', (route) => route.fulfill({ path: image, contentType: 'image/png' }));
    await page.route('**/comparison/group/*/mockup', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Comparison original</h1>' }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const group = page.locator('#card-q-approve .mgroup-approval');
    const link = group.getByRole('link', { name: 'Open full size' });
    const answer = group.getByRole('button', { name: 'Approve these mockups' });
    await expect(link).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Answer in your own words' })).toBeVisible();
    await expect(group.locator('.mg-opt')).toHaveCount(3);
    await group.locator('.mg-item').nth(1).click();
    await group.locator('.mockup-preview-link').click();
    await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
    await page.keyboard.press('Escape');
    await group.locator('.mg-item').first().click();
    let a = await link.boundingBox(), b = await answer.boundingBox();
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
    expect(a.x).toBeLessThan(b.x);
    for (const mode of ['dark', 'light']) {
      await page.evaluate(async (mode) => {
        const url = '/wheelchair/api/settings/theme';
        const now = await (await fetch(url)).json();
        const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'default', mode, accent: null, revision: now.revision }) });
        if (!response.ok) throw new Error(await response.text());
      }, mode);
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
      const colours = await group.evaluate((node) => {
        const stage = node.querySelector('.mg-stage'), frame = node.querySelector('.mockup-box');
        const probe = document.createElement('div');
        probe.style.background = 'var(--panel-3)';
        probe.style.borderColor = 'color-mix(in srgb, var(--dim) 60%, var(--panel-3))';
        node.append(probe);
        const result = [getComputedStyle(stage).backgroundColor, getComputedStyle(probe).backgroundColor, getComputedStyle(frame).borderColor, getComputedStyle(probe).borderColor];
        probe.remove();
        return result;
      });
      expect(colours[0]).toBe(colours[1]);
      expect(colours[2]).toBe(colours[3]);
      for (const box of [page.locator('.gallery-preview .mockup-box'), page.locator('.card-image .image-half .mockup-box')]) {
        await expect(box).toHaveCSS('border-color', colours[3]);
      }
      const reply = page.locator('[data-key="mockup:r1"]');
      const comparison = page.locator('[data-key="comparison:group"]');
      await expect(reply.locator('.mg-stage')).toBeVisible();
      await expect(comparison.locator('.mockup-box')).toBeVisible();
      await reply.locator('.mg-item').nth(1).click();
      await reply.locator('.mockup-preview-link').click();
      await expect(page.frameLocator('.mo-dialog iframe').getByText('Second screen')).toBeVisible();
      await page.keyboard.press('Escape');
      await reply.locator('.mg-item').first().click();
      await comparison.locator('.mockup-preview-link').click();
      await expect(page.frameLocator('.mo-dialog iframe').getByText('Comparison original')).toBeVisible();
      await page.keyboard.press('Escape');
      const comparisonColours = await comparison.locator('.comparison-half:last-child').evaluate((node) => {
        const stage = node.querySelector('.mg-stage'), frame = node.querySelector('.mockup-box');
        return [getComputedStyle(stage).backgroundColor, getComputedStyle(frame).borderColor];
      });
      expect(comparisonColours).toEqual([colours[1], colours[3]]);
      if (process.env.T4_CAPTURE_DIR) {
        await reply.screenshot({ path: path.join(process.env.T4_CAPTURE_DIR, `t4-reply-${mode}.png`) });
        await comparison.screenshot({ path: path.join(process.env.T4_CAPTURE_DIR, `t4-comparison-${mode}.png`) });
        await group.screenshot({ path: path.join(process.env.T4_CAPTURE_DIR, `t4-approval-${mode}.png`) });
      }
      await reply.locator('.mg-item').last().click();
      const unavailable = reply.locator('.mg-unavailable');
      await expect(unavailable).toBeVisible();
      const ink = await unavailable.evaluate((node) => {
        const probe = document.createElement('span'); probe.style.color = 'var(--ink-2)'; node.append(probe);
        const result = [getComputedStyle(node).color, getComputedStyle(probe).color]; probe.remove(); return result;
      });
      expect(ink[0]).toBe(ink[1]);
      await reply.locator('.mg-item').first().click();
    }
    await page.setViewportSize({ width: 320, height: 1100 });
    a = await link.boundingBox(); b = await answer.boundingBox();
    expect(a.y).toBeLessThan(b.y);
    const controls = await group.locator('.mg-controls').boundingBox();
    expect(Math.abs((b.x + b.width) - (controls.x + controls.width - 12))).toBeLessThan(2);
    await group.locator('.mg-item').last().click();
    await expect(group.locator('.mg-actions')).toBeHidden();
    const unavailablePositions = await group.locator('.mg-opt').evaluateAll((nodes) => nodes.map((node) => { const r = node.getBoundingClientRect(), parent = node.parentElement.getBoundingClientRect(); return [r.x - parent.x, r.y - parent.y]; }));
    withdrawn = true;
    await page.reload();
    await expect(link).toHaveCount(0);
    const withdrawnPositions = await group.locator('.mg-opt').evaluateAll((nodes) => nodes.map((node) => { const r = node.getBoundingClientRect(), parent = node.parentElement.getBoundingClientRect(); return [r.x - parent.x, r.y - parent.y]; }));
    expect(unavailablePositions).toEqual(withdrawnPositions);
    await expect(group.locator('.mockup-preview-link')).toHaveCount(0);
    await group.locator('.mockup-box').click();
    await expect(page.locator('.mo-dialog')).toHaveCount(0);
  });
});
