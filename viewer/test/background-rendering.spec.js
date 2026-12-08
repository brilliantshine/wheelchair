'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn } = require('./helpers/app-threads-world');

const fixtures = path.join(__dirname, 'fixtures/background-browser');
let ctx, thread, plan, graph;

test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  thread = await ctx.make({ cli: 'claude' });
  await ctx.transcript(thread.id);
  plan = path.join(ctx.state, 'worktree/docs/plans/dark');
  await fs.mkdir(path.join(plan, 'graphs'), { recursive: true });
  await fs.copyFile(path.join(__dirname, 'fixtures/plan-doc/PLAN.md'), path.join(plan, 'PLAN.md'));
  await fs.appendFile(path.join(plan, 'PLAN.md'), '\n' + 'A readable paragraph for scrolling.\n\n'.repeat(80));
  graph = path.join(plan, 'graphs/flow.json');
  await fs.copyFile(path.join(__dirname, 'fixtures/canonical.json'), graph);
  await ctx.patch(thread.id, t => { t.worktree = path.join(ctx.state, 'worktree'); t.slug = 'dark'; });
  await ctx.post(thread.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Flow', format: 'graph' });
  await signIn(page, ctx);
  // Reading chat registers the plan and its graphs with the isolated server.
  const response = await page.request.get(`${ctx.server.url}/api/threads/${thread.id}/chat?token=${ctx.server.token}`);
  expect(response.ok()).toBeTruthy();
});
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

async function settings(page) {
  await page.goto(`${ctx.server.url}/app/settings#you`);
  await expect.poll(() => page.evaluate(() => window.wcBackground.current().metadata !== null)).toBe(true);
}
async function choose(page, file, type) {
  await page.getByLabel('Choose background image').setInputFiles({ name: file, mimeType: type, buffer: await fs.readFile(path.join(fixtures, file)) });
  await expect(page.locator('.background-layer img')).toHaveCount(1);
  await expect(page.locator('.background-editor').getByRole('button', { name: 'Save', exact: true })).toBeEnabled();
}
async function save(page) {
  await page.locator('.background-editor').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.background-editor').getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
}
async function solid(locator) {
  await expect(locator).toBeVisible();
  const color = await locator.evaluate(e => getComputedStyle(e).backgroundColor);
  expect(color, 'content surface must have an opaque background').toMatch(/^rgb\(\d+, \d+, \d+\)$/);
  expect(await locator.evaluate(e => { for (let node = e; node; node = node.parentElement) { if (Number(getComputedStyle(node).opacity) !== 1) return false; } return true; }), 'surface ancestors must not fade text or controls over the image').toBe(true);
}
async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
}
async function active(page) {
  await expect(page.locator('.background-layer img')).toHaveCount(1);
  await expect(page.locator('html')).toHaveClass(/background-active/);
  await expect(page.locator('.background-layer')).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('.background-layer')).toHaveCSS('pointer-events', 'none');
  expect(await page.locator('script[src$="/background.js"]').count()).toBe(1);
  expect(await page.locator('link[href$="/background.css"]').count()).toBe(1);
  await noOverflow(page);
}
async function screenshot(page, testInfo, label, width) {
  const file = testInfo.outputPath(`${label}-${width}.png`);
  await page.screenshot({ path: file });
  console.log(`T6 screenshot: ${file}`);
}
async function changingPixels(page) {
  // Sample a visible Settings gutter, avoiding controls, via the browser's native paint.
  const samples = [];
  for (let i = 0; i < 12; i++) {
    const image = await page.screenshot({ clip: { x: 1240, y: 800, width: 8, height: 8 }, animations: 'allow' });
    samples.push(image.toString('base64'));
    await page.waitForTimeout(120);
  }
  expect(new Set(samples).size, 'native GIF should show distinct frames').toBeGreaterThan(1);
}

test('native finite-loop GIF keeps changing after preview and save, refresh and opacity', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 850 });
  await settings(page);
  await choose(page, 'finite-colors.gif', 'image/gif');
  // Two 300ms frames, finite repeat count 1: the original stops by 1.2 seconds.
  await page.waitForTimeout(1600);
  await page.evaluate(() => { window.original = document.querySelector('.background-layer img'); window.originalSrc = window.original.src; });
  let imageRequests = 0;
  page.on('request', req => { if (req.url().includes('/settings/background/image/')) imageRequests++; });
  await page.evaluate(() => window.wcBackground.refresh());
  await page.waitForTimeout(150);
  await page.getByLabel('Visibility').fill('80');
  await expect(page.locator('.background-layer')).toHaveCSS('opacity', '0.8');
  expect(await page.evaluate(() => document.querySelector('.background-layer img') === window.original && window.original.src === window.originalSrc)).toBe(true);
  expect(imageRequests).toBe(0);
  await changingPixels(page);
  await save(page);
  await expect.poll(() => page.evaluate(() => document.querySelector('.background-layer img')?.src.includes('/settings/background/image/'))).toBe(true);
  await page.waitForTimeout(1600);
  await page.evaluate(() => { window.original = document.querySelector('.background-layer img'); window.originalSrc = window.original.src; });
  imageRequests = 0;
  await page.evaluate(() => window.wcBackground.refresh());
  await page.waitForTimeout(150);
  await page.getByLabel('Visibility').fill('60');
  await expect(page.locator('.background-layer')).toHaveCSS('opacity', '0.6');
  expect(await page.evaluate(() => document.querySelector('.background-layer img') === window.original && window.original.src === window.originalSrc)).toBe(true);
  expect(imageRequests).toBe(0);
  await changingPixels(page);
});

test('shared pages and standalone or framed documents use the expected appearance', async ({ page }) => {
  await settings(page); await choose(page, 'quadrants.png', 'image/png'); await save(page);
  const chat = await page.request.get(`${ctx.server.url}/api/threads/${thread.id}/chat?token=${ctx.server.token}`).then(r => r.json());
  const card = chat.cards.find(c => c.kind === 'diagram');
  const framedRequests = [];
  page.on('request', request => { if (request.frame() !== page.mainFrame() && request.url().includes('/settings/background')) framedRequests.push(request.url()); });
  const pages = [
    ['/app/projects', '.v-features'], ['/app/threads', '.col-list'],
    [`/app/thread?id=${thread.id}`, '#composer'], ['/app/new', '#new-form'],
    [`/app/agents?lead=${thread.id}`, '.agents-header'], ['/app/settings#you', '.background-editor .box'],
    ['/app/terminal?login=default-claude&machine=hub', '.term-bar'],
    [`/app/doc?thread=${thread.id}&file=PLAN.md`, '#content'],
    [`/app/file?thread=${thread.id}&file=1-missing.txt`, '#message'],
    [`/app/picture?thread=${thread.id}&card=${card.id}`, 'iframe.picture-frame'],
    [`/docs?plan=${encodeURIComponent(plan)}&file=PLAN.md`, '#content'],
  ];
  for (const [url, surface] of pages) {
    await page.goto(ctx.server.url + url);
    await active(page); await solid(page.locator(surface).first());
    if (url === '/app/threads') {
      const r = await page.locator('.placeholder').evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
      expect(r, '.placeholder').toBeGreaterThan(0);
    }
    if (url.startsWith('/app/picture')) {
      await solid(page.locator('.picture-bar'));
      await expect(page.frameLocator('iframe.picture-frame').locator('svg#canvas')).toBeVisible();
      expect(await page.frameLocator('iframe.picture-frame').locator('html').evaluate(el => ({ active: el.classList.contains('background-active'), controller: !!window.wcBackground, layers: document.querySelectorAll('.background-layer').length }))).toEqual({ active: false, controller: false, layers: 0 });
    }
  }
  expect(framedRequests).toEqual([]);
  // Shipped documents prohibit framing with CSP. For this defensive-guard test only,
  // remove that child response directive; keep the production headers unchanged.
  await page.goto(`${ctx.server.url}/app/threads`);
  // Framed app and legacy documents must not initialize appearance at all.
  for (const url of [`/wheelchair/app/doc?thread=${thread.id}&file=PLAN.md`, `/wheelchair/docs?plan=${encodeURIComponent(plan)}&file=PLAN.md`]) {
    await page.route(new URL(url, ctx.server.url).href, async route => {
      const response = await route.fetch();
      const headers = { ...response.headers() };
      headers['content-security-policy'] = headers['content-security-policy'].replace(/;?\s*frame-ancestors[^;]*/g, '');
      await route.fulfill({ response, headers });
    }, { times: 1 });
    const requests = [];
    const listener = req => { if (req.frame() !== page.mainFrame() && req.url().includes('/settings/background')) requests.push(req.url()); };
    page.on('request', listener);
    await page.evaluate(src => { const f = document.createElement('iframe'); f.id = 'test-frame'; f.src = src; document.body.appendChild(f); }, url);
    const frame = page.frameLocator('#test-frame'); await expect(frame.locator('#content h1')).toBeVisible();
    expect(await frame.locator('html').evaluate(el => ({ active: el.classList.contains('background-active'), controller: !!window.wcBackground, layers: document.querySelectorAll('.background-layer').length }))).toEqual({ active: false, controller: false, layers: 0 });
    expect(requests).toEqual([]);
    await page.locator('#test-frame').evaluate(el => el.remove()); page.off('request', listener);
  }
  const requests = [];
  page.on('request', req => { if (req.url().includes('/settings/background')) requests.push(req.url()); });
  await page.goto(`${ctx.server.url}/?path=${encodeURIComponent(graph)}`);
  await expect(page.locator('svg#canvas')).toBeVisible();
  expect(await page.evaluate(() => ({ active: document.documentElement.classList.contains('background-active'), controller: !!window.wcBackground, layers: document.querySelectorAll('.background-layer').length }))).toEqual({ active: false, controller: false, layers: 0 });
  expect(requests).toEqual([]);
});

for (const width of [1280, 390]) {
  test(`representative interactions and solid surfaces at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 850 });
    await settings(page); await choose(page, 'quadrants.png', 'image/png');
    await page.getByLabel('Visibility').fill('100'); await save(page);
    await active(page); await solid(page.locator('.background-editor .box'));
    await page.getByLabel('Visibility').focus(); await expect(page.getByLabel('Visibility')).toBeFocused();
    await screenshot(page, testInfo, 'settings', width);
    await page.goto(`${ctx.server.url}/app/thread?id=${thread.id}`);
    await active(page); await solid(page.locator('#composer')); await solid(page.locator('.bubble.assistant').first()); await solid(page.locator('.lead-by-name').first());
    const statusStyles = await page.evaluate(() => {
      const reason = getComputedStyle(document.querySelector('#export-reason'));
      const working = getComputedStyle(document.querySelector('#working'));
      return {
        reason: { radius: parseFloat(reason.borderTopLeftRadius), pad: parseFloat(reason.paddingLeft), bg: reason.backgroundColor },
        workingBg: working.backgroundColor,
      };
    });
    expect(statusStyles.reason.bg, '#export-reason').toMatch(/^rgb\(\d+, \d+, \d+\)$/);
    expect(statusStyles.reason.radius, '#export-reason').toBeGreaterThan(0);
    expect(statusStyles.reason.pad, '#export-reason').toBeGreaterThan(0);
    expect(statusStyles.workingBg, '#working floats without a box').toBe('rgba(0, 0, 0, 0)');
    await page.locator('#msg').fill('Background does not block input'); await expect(page.locator('#msg')).toBeFocused();
    await expect(page.locator('#msg')).toHaveValue('Background does not block input');
    const frame = page.locator('iframe.diagram').first(); await solid(frame);
    await expect(frame.contentFrame().locator('svg#canvas')).toBeVisible();
    await screenshot(page, testInfo, 'thread', width);
    await page.goto(`${ctx.server.url}/app/agents?lead=${thread.id}`); await active(page); await solid(page.locator('.agents-header'));
    if (width === 390) await solid(page.locator('.agents-back').first());
    const info = page.getByRole('button', { name: 'How to read this tree' });
    await info.click(); await expect(page.locator('.agents-info')).toBeVisible();
    await page.keyboard.press('Escape'); await expect(page.locator('.agents-info')).toBeHidden();
    await screenshot(page, testInfo, 'agents', width);
    await page.route('**/api/accounts/*/signin/hub/pane', route => route.fulfill({ json: { text: Array.from({ length: 100 }, (_, i) => `Terminal line ${i}`).join('\n') } }));
    await page.goto(`${ctx.server.url}/app/terminal?login=default-claude&machine=hub`);
    await active(page); await solid(page.locator('.term-bar')); await solid(page.locator('.tv-host')); await solid(page.locator('.tv-view'));
    await page.getByRole('button', { name: 'View only' }).click();
    await page.getByRole('button', { name: 'Typing' }).focus();
    await expect(page.getByRole('button', { name: 'Typing' })).toBeFocused();
    const notice = page.getByText('Keys and pastes go straight', { exact: false });
    await expect(notice).toBeVisible();
    expect(await notice.evaluate(e => getComputedStyle(e.closest('.tv-view')).backgroundColor)).toMatch(/^rgb\(/);
    await screenshot(page, testInfo, 'terminal', width);
    await page.goto(`${ctx.server.url}/app/doc?thread=${thread.id}&file=PLAN.md`);
    await active(page); await solid(page.locator('#content')); await expect(page.locator('#content h1')).toHaveText('Dark mode plan');
    await page.getByRole('link', { name: /Back to the thread/ }).focus(); await expect(page.getByRole('link', { name: /Back to the thread/ })).toBeFocused();
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await noOverflow(page);
  });
}

const CLEAR = 'rgba(0, 0, 0, 0)';
const css = (locator, ...names) => locator.evaluate((el, list) => list.map(name => getComputedStyle(el)[name]), names);
const box = locator => locator.evaluate(el => el.getBoundingClientRect().toJSON());
function inside(inner, outer) {
  expect(inner.left).toBeGreaterThanOrEqual(outer.left - 0.5);
  expect(inner.right).toBeLessThanOrEqual(outer.right + 0.5);
  expect(inner.top).toBeGreaterThanOrEqual(outer.top - 0.5);
  expect(inner.bottom).toBeLessThanOrEqual(outer.bottom + 0.5);
}
async function panel(locator, padding = '14px 16px', radius = '14px') {
  await solid(locator);
  expect(await css(locator, 'padding', 'borderRadius')).toEqual([padding, radius]);
}
async function useBackground(page, width) {
  await page.setViewportSize({ width, height: 850 });
  await settings(page); await choose(page, 'quadrants.png', 'image/png');
  await page.getByLabel('Visibility').fill('100'); await save(page);
}
async function removeBackground(page) {
  await settings(page);
  await page.locator('.background-editor').getByRole('button', { name: 'Remove background' }).click();
  await save(page);
}
async function setMode(page, mode) {
  expect(await page.evaluate(async next => {
    const url = '/wheelchair/api/settings/theme';
    const now = await fetch(url).then(r => r.json());
    const token = await fetch('/wheelchair/api/token').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json', ...(token.token ? { 'x-graph-token': token.token } : {}) },
      body: JSON.stringify({ preset: 'default', mode: next, accent: null, revision: now.revision }) });
    return response.status;
  }, mode)).toBe(200);
}

for (const width of [1280, 390]) {
  test(`New thread keeps its title inside the form block at ${width}px`, async ({ page }) => {
    const padding = width === 390 ? '12px' : '14px 16px';
    await useBackground(page, width);
    for (const mode of ['dark', 'light']) {
      await setMode(page, mode);
      await page.goto(`${ctx.server.url}/app/new`); await active(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
      const title = page.locator('#new-form > h1'), form = page.locator('#new-form'), saved = page.locator('.new-screen .saved');
      await expect(title).toHaveText('New thread');
      await expect(title).toHaveCSS('text-align', 'center');
      await expect(title).toHaveCSS('margin-bottom', '4px');
      // The block owns the surface; the title has no box of its own.
      expect(await css(title, 'backgroundColor', 'padding')).toEqual([CLEAR, '0px']);
      await panel(form, padding); await panel(saved, padding);
      const [t, f, v] = [await box(title), await box(form), await box(saved)];
      inside(t, f);
      expect(Math.abs((t.left + t.width / 2) - (f.left + f.width / 2))).toBeLessThanOrEqual(1);
      expect(v.top).toBeGreaterThan(f.bottom);
      await noOverflow(page);
    }
    await removeBackground(page);
    await page.goto(`${ctx.server.url}/app/new`);
    await expect(page.locator('html')).not.toHaveClass(/background-active/);
    const title = page.locator('#new-form > h1');
    await expect(title).toHaveCSS('text-align', 'start');
    await expect(title).toHaveCSS('margin-bottom', '10px');
    await expect(title).toHaveCSS('font-size', '22px');
    for (const surface of [page.locator('#new-form'), page.locator('.new-screen .saved')]) {
      expect(await css(surface, 'backgroundColor', 'padding', 'borderRadius')).toEqual([CLEAR, '0px', '0px']);
    }
  });

  test(`Features groups Needs you and the stages into two panels at ${width}px`, async ({ page }) => {
    await useBackground(page, width);
    // A second project with nothing in it, to filter everything out with.
    await page.route('**/api/new-thread*', route => route.fulfill({ json: {
      machine: 'hub', machines: ['hub'], default_folder: '/tmp', saved: [], found: [{ name: 'quiet', path: '/tmp/quiet' }], previous: [],
    } }));
    const open = async () => { await page.goto(`${ctx.server.url}/app/projects`); await active(page); await expect(page.locator('.v-group')).toHaveCount(9); };
    await open();
    await expect(page.locator('#needs')).toBeHidden();
    await ctx.post(thread.id, { kind: 'question', fits: 'Planning', question: 'Which layout?', leaning: 'a', why: 'Less noise.',
      options: [{ id: 'a', label: 'Grouped', consequence: 'Calm' }, { id: 'b', label: 'Loose', consequence: 'Busy' }] });
    for (const mode of ['dark', 'light']) {
      await setMode(page, mode);
      await open();
      await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
      const needs = page.locator('#needs.v-needs'), features = page.locator('.v-features');
      await expect(needs.locator('.need')).toHaveCount(1);
      await panel(needs); await panel(features);
      await expect(page.locator('.home-main')).toHaveCSS('background-color', CLEAR);
      for (const head of await page.locator('.section-head').all()) expect(await css(head, 'backgroundColor', 'padding')).toEqual([CLEAR, '0px']);
      inside(await box(needs.locator('.section-head')), await box(needs));
      inside(await box(needs.locator('#needs-list')), await box(needs));
      inside(await box(features.locator('.section-head')), await box(features));
      inside(await box(features.locator('.stages-scroll')), await box(features));
      expect((await box(features)).top).toBeGreaterThan((await box(needs)).bottom);
      const emptyStop = page.locator('.v-group.empty').first();
      const emptyHead = emptyStop.locator('.stage-head');
      await expect(emptyStop).toBeVisible();
      await expect(emptyStop.locator('.v-list')).toHaveCount(0);
      await expect(emptyHead).toBeVisible();
      await expect(emptyHead).toHaveCSS('opacity', '1');
      await expect(emptyHead).toHaveCSS('background-color', CLEAR);
      expect(await emptyHead.evaluate(el => {
        for (let node = el; node && node !== document.body; node = node.parentElement) if (Number(getComputedStyle(node).opacity) !== 1) return false;
        return /^rgb\(/.test(getComputedStyle(el.closest('.v-features')).backgroundColor);
      })).toBe(true);
      if (width === 1280) {
        const emptyBox = await box(emptyStop);
        const popBox = await box(page.locator('.v-group.has-items').first());
        expect(emptyBox.width).toBeLessThan(popBox.width);
      } else {
        const ys = await page.locator('.v-group').evaluateAll(els => els.map(e => e.getBoundingClientRect().y));
        for (let i = 1; i < ys.length; i++) expect(ys[i]).toBeGreaterThan(ys[i - 1]);
      }
      await noOverflow(page);
    }
    if (width === 1280) {
      await page.setViewportSize({ width: 1024, height: 768 });
      const overflowBar = page.locator('#stages-overflow');
      if (await overflowBar.isVisible()) {
        inside(await box(overflowBar), await box(page.locator('.v-features')));
      }
      inside(await box(page.locator('.v-features .stages-scroll')), await box(page.locator('.v-features')));
      await noOverflow(page);
      await page.setViewportSize({ width, height: 900 });
      await page.locator('.side-row', { hasText: 'quiet' }).click();
    } else {
      const value = await page.locator('#project-picker option').evaluateAll(opts => opts.find(o => o.textContent.includes('quiet'))?.value);
      expect(value).toBeTruthy();
      await page.locator('#project-picker').selectOption(value);
    }
    await panel(page.locator('#project-head'));
    await expect(page.locator('#needs')).toBeHidden();
    await expect(page.locator('#empty')).toBeVisible();
    inside(await box(page.locator('#empty')), await box(page.locator('.v-features')));
  });

  test(`Agents groups its header and draws bolder tree lines at ${width}px`, async ({ page }) => {
    const child = name => ({ name, role: 'worker', display_title: name, live: true, state: 'working', children: [] });
    const session = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [child('wc-a-one'), child('wc-a-two')] };
    const lead = { thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', counts: { total: 3, working: 3 }, session, asides: [], question_paths: [['wc-a-one', 'wc-a-lead']] };
    let machines = [];
    await useBackground(page, width);
    await page.route('**/api/agents', route => route.fulfill({ json: { leads: [lead], machines } }));
    const open = async () => { await page.goto(`${ctx.server.url}/app/agents?lead=a`); await expect(page.locator('.agents-tree [data-session]')).toHaveCount(3); };
    const header = page.locator('.agents-header'), toolbar = page.locator('.agents-toolbar'), list = page.locator('.agents-children');
    const ink = () => page.evaluate(() => { const e = document.createElement('i'); e.style.color = 'var(--ink-2)'; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; });
    for (const mode of ['dark', 'light']) {
      await setMode(page, mode);
      machines = [{ machine: 'node-9', reachable: false }];
      await open(); await active(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
      await panel(header);
      await panel(page.locator('.agent-unreachable'), '10px 14px', '10px');
      for (const part of ['.agents-heading', '.agents-thread', '.agents-count', '.agents-finished-bar', '.agents-path-legend']) {
        const piece = header.locator(part);
        await expect(piece).toHaveCSS('background-color', CLEAR);
        inside(await box(piece), await box(header));
      }
      if (width === 1280) {
        await panel(toolbar, '6px', '10px');
        await expect(toolbar.getByRole('button', { name: 'Full size' })).toHaveText('100%');
        await expect(toolbar.getByRole('button')).toHaveCount(4);
        const [h, t] = [await box(header), await box(toolbar)];
        expect(t.left).toBeGreaterThanOrEqual(h.right);
        expect(Math.abs(t.top - h.top)).toBeLessThanOrEqual(1);
        for (const [selector, pseudo, side] of [['.agents-children', '::before', 'Left'], ['.agents-children > .agents-branch', '::before', 'Left'], ['.agents-children > .agents-branch', '::after', 'Top']]) {
          const line = await page.locator(selector).first().evaluate((el, [p, s]) => { const c = getComputedStyle(el, p); return [c[`border${s}Width`], c[`border${s}Color`], c.filter]; }, [pseudo, side]);
          expect(line.slice(0, 2), `${selector}${pseudo}`).toEqual(['2px', await ink()]);
          expect(line[2]).toContain('drop-shadow');
        }
        const path = page.locator('.agents-path-overlay path').first();
        await expect(path).toHaveCSS('stroke-width', '3px');
        expect(await path.evaluate(el => getComputedStyle(el).filter)).toContain('drop-shadow');
      } else {
        await expect(toolbar).toBeHidden();
        await solid(page.locator('.agents-back').first());
        expect((await box(header)).top).toBeGreaterThanOrEqual((await box(page.locator('.agents-main > .agents-back'))).bottom);
        await expect(list).toHaveCSS('border-left-width', '2px');
        // This list carries the question path, so it keeps the warning colour.
        await expect(list).toHaveClass(/question-path-line/);
        expect(await list.evaluate(el => { const e = document.createElement('i'); e.style.color = 'var(--warn)'; el.append(e); const same = getComputedStyle(e).color === getComputedStyle(el).borderLeftColor; e.remove(); return same; })).toBe(true);
        await list.evaluate(el => el.classList.remove('question-path-line'));
        await expect(list).toHaveCSS('border-left-color', await ink());
      }
      await noOverflow(page);
    }
    // With no leads the page shows only its empty line, which needs its own surface.
    await page.route('**/api/agents', route => route.fulfill({ json: { leads: [], machines: [] } }));
    await page.goto(`${ctx.server.url}/app/agents`);
    await panel(page.locator('#empty'), '10px 14px', '10px');
    await page.route('**/api/agents', route => route.fulfill({ json: { leads: [lead], machines: [] } }));
    await removeBackground(page);
    await open();
    await expect(page.locator('html')).not.toHaveClass(/background-active/);
    expect(await css(header, 'backgroundColor', 'padding')).toEqual([CLEAR, '0px']);
    if (width === 1280) {
      await expect(page.locator('.agents-top')).toHaveCSS('flex-direction', 'row');
      expect(await css(toolbar, 'backgroundColor', 'padding')).toEqual([CLEAR, '0px']);
      const [h, t] = [await box(header), await box(toolbar)];
      expect(t.left).toBeGreaterThanOrEqual(h.right);
      expect(Math.abs(t.top - h.top)).toBeLessThanOrEqual(1);
      expect(await list.evaluate(el => getComputedStyle(el, '::before').borderLeftWidth)).toBe('1px');
    } else {
      await expect(page.locator('.agents-top')).toHaveCSS('flex-direction', 'column');
      await expect(list).toHaveCSS('border-left-width', '1px');
    }
  });
}

// A long title and a question path near the breakpoint and at a wide desktop, then Fit and a poll redraw.
for (const width of [900, 1280]) test(`Agents header wraps at ${width}px and the question path stays aligned after Fit and a redraw`, async ({ page }) => {
  const title = 'A very long thread title that keeps going about grouped background panels '.repeat(3) + 'unbroken'.repeat(30);
  const worker = (name, children = []) => ({ name, role: 'worker', display_title: name, live: true, state: 'working', children });
  const session = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [worker('wc-a-one', [worker('wc-a-deep')]), ...[2, 3, 4, 5, 6].map(n => worker(`wc-a-${n}`))] };
  const lead = { thread_id: 'a', thread_title: title, lead_name: 'Alpha', project: 'project-a', stage: 'building', counts: { total: 8, working: 8 }, session, asides: [], question_paths: [['wc-a-deep', 'wc-a-one', 'wc-a-lead']] };
  await useBackground(page, width);
  let polls = 0;
  await page.route('**/api/agents', route => { polls++; return route.fulfill({ json: { leads: [lead], machines: [] } }); });
  await page.goto(`${ctx.server.url}/app/agents?lead=a`);
  await expect(page.locator('.agents-path-overlay path')).toHaveCount(2);
  // The first segment runs from the asking box's top to its parent's bottom.
  const misalignment = () => page.evaluate(() => {
    const overlay = document.querySelector('.agents-path-overlay'), path = overlay?.querySelector('path');
    if (!path) return Infinity;
    const at = length => { const p = path.getPointAtLength(length).matrixTransform(path.getScreenCTM()); return p; };
    const from = at(0), to = at(path.getTotalLength());
    const a = document.querySelector('[data-session="wc-a-deep"]').getBoundingClientRect(), b = document.querySelector('[data-session="wc-a-one"]').getBoundingClientRect();
    return Math.max(Math.abs(from.x - a.left - a.width / 2), Math.abs(from.y - a.top), Math.abs(to.x - b.left - b.width / 2), Math.abs(to.y - b.bottom));
  });
  const usable = async () => {
    const main = await box(page.locator('.agents-main')), header = await box(page.locator('.agents-header')), toolbar = await box(page.locator('.agents-toolbar'));
    // Beside the header when the column has room, otherwise under it; never over it or past the column.
    if (width === 1280) expect(toolbar.left).toBeGreaterThanOrEqual(header.right);
    else expect(toolbar.top).toBeGreaterThanOrEqual(header.bottom);
    inside(header, main); inside(toolbar, main);
    expect(await page.locator('.agents-header').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect((await box(page.locator('.agents-thread'))).height).toBeGreaterThan(60);
    for (const button of await page.locator('.agents-toolbar button').all()) inside(await box(button), toolbar);
    await noOverflow(page);
  };
  await usable();
  await page.getByRole('button', { name: 'Fit', exact: true }).click();
  await expect(page.locator('.agents-zoom')).not.toHaveText('100%');
  const zoom = await page.locator('.agents-zoom').textContent();
  const seen = polls;
  await page.evaluate(() => { window.oldTree = document.querySelector('.agents-tree'); });
  await expect.poll(() => polls, { timeout: 12000 }).toBeGreaterThan(seen);
  await expect.poll(() => page.evaluate(() => window.oldTree !== document.querySelector('.agents-tree'))).toBe(true);
  await expect(page.locator('.agents-zoom')).toHaveText(zoom);
  await expect.poll(misalignment).toBeLessThanOrEqual(2);
  await usable();
});

test('the phone Settings root is one panel', async ({ page }) => {
  await useBackground(page, 390);
  for (const mode of ['dark', 'light']) {
    await setMode(page, mode);
    await page.goto(`${ctx.server.url}/app/settings`); await active(page);
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
    const root = page.locator('.cat-root');
    await panel(root);
    for (const part of ['h1', '.lede']) {
      await expect(root.locator(`> ${part}`)).toHaveCSS('background-color', CLEAR);
      inside(await box(root.locator(`> ${part}`)), await box(root));
    }
    inside(await box(root.locator('.category-list')), await box(root));
    await noOverflow(page);
  }
});

test('thread composer waits for thread data while appearance metadata remains slow', async ({ page }) => {
  await ctx.patch(thread.id, (t) => { t.sessions[0].turn_ended = false; });
  let releaseChat, releaseAppearance, chatStarted, appearanceStarted;
  const chat = new Promise(resolve => { releaseChat = resolve; });
  const appearance = new Promise(resolve => { releaseAppearance = resolve; });
  const chatSeen = new Promise(resolve => { chatStarted = resolve; });
  const appearanceSeen = new Promise(resolve => { appearanceStarted = resolve; });
  await page.route((url) => isChatPoll(url, thread.id), async route => { chatStarted(); await chat; await route.continue().catch(() => {}); });
  await page.route('**/api/settings/background', async route => { appearanceStarted(); await appearance; await route.continue().catch(() => {}); });
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${thread.id}`);
    await Promise.all([chatSeen, appearanceSeen]);
    await expect(page.locator('#msg')).toBeDisabled();
    await expect(page.locator('#send')).toBeDisabled();
    await expect(page.locator('#attach')).toBeDisabled();
    releaseChat();
    await expect(page.locator('#msg')).toBeEnabled();
    await page.locator('#msg').fill('Thread data is ready');
    const response = page.waitForResponse(r => r.request().method() === 'POST' && r.url().endsWith(`/threads/${thread.id}/messages`));
    await page.locator('#send').click();
    expect((await response).status()).toBe(202);
    await expect(page.locator('#msg')).toHaveValue('');
    await expect(page.locator('#chat .bubble.pending')).toContainText('queued');
  } finally { releaseChat(); releaseAppearance(); }
});

test('Settings loading indicator floats with text-shadow only when a background is active', async ({ page }) => {
  const checkLoading = async (withBg) => {
    let release, started;
    const hold = new Promise(resolve => { release = resolve; });
    const seen = new Promise(resolve => { started = resolve; });
    await page.route('**/api/settings', async route => { started(); await hold; await route.continue().catch(() => {}); });
    try {
      await page.goto(`${ctx.server.url}/app/settings`);
      await seen;
      if (withBg) await active(page);
      const loading = page.locator('#loading');
      await expect(loading).toBeVisible();
      await expect(loading).toHaveCSS('background-color', CLEAR);
      if (withBg) expect(await loading.evaluate(el => getComputedStyle(el).textShadow)).not.toBe('none');
      else await expect(loading).toHaveCSS('text-shadow', 'none');
    } finally {
      release();
      await page.unroute('**/api/settings');
    }
    await expect(page.locator('#loading')).toHaveCount(0);
  };
  await checkLoading(false);
  await useBackground(page, 1280);
  await checkLoading(true);
});
