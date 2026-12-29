'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { machinePost } = require('./helpers/app');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { execFileSync } = require('node:child_process');
const { setTheme, finger } = require('./helpers/mockup-popup');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterAll(async () => { await ctx?.close(); });

async function publishComparison(made, member, image, suffix = 'one', size = { width: 1200, height: 680 }) {
  const stored = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${made.id}.json`), 'utf8'));
  const run = stored.local_run_id;
  const build = { run_id: run, approval_id: 'approved', mode: 'comparison' };
  const sharer = { name: 'split-sharer-' + suffix, role: 'sub-lead', live: false, status: 'stopped', local_run_id: run, comparison_build: build };
  const worker = { name: 'split-worker-' + suffix, role: 'worker', live: false, local_run_id: run, attempt_id: 'attempt-' + suffix, started_by: sharer.name, comparison_build: build, comparison_report: { task: 'T1', acceptance_id: 'accepted-' + suffix } };
  await ctx.patch(made.id, thread => { thread.comparison_build = build; thread.sessions.push(sharer, worker); });
  const revision = execFileSync('git', ['-C', stored.project, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const result = await machinePost(ctx, '/machine/cards', { kind: 'result', task: 'T1', outcome: 'done', report: 'report.md', summary: 'Built', commit: revision,
    session: worker.name, thread_id: made.id, delivery_id: 'result-' + suffix, comparison_result: { id: 'result-' + suffix, key: 'key-' + suffix, revision, report: { path: 'report.md' } } });
  expect(result.status).toBe(202);
  const filename = '0-wc-comparison-' + suffix + '.png';
  await fs.copyFile(image, path.join(ctx.machine.uploadsDir, made.id, filename));
  const payload = { version: 1, thread_id: made.id, local_run_id: run, checkpoint_id: 'checkpoint-' + suffix, result_id: 'result-' + suffix, sharing_session: sharer.name,
    shared_at: Date.now(), sequence: 1, order: 0,
    entries: [{ id: 'entry', screen: 'First', screenshot: { file: filename, ...size }, mockup: { member_id: member } }] };
  const proof = { thread_id: made.id, local_run_id: run, checkpoint_id: 'checkpoint-' + suffix, result_id: 'result-' + suffix, sharing_session: sharer.name,
    cohort_id: 'accepted-' + suffix, report_ids: ['result-' + suffix], scope: { thread_id: made.id, local_run_id: run, reporter: worker.name, attempt: 'attempt-' + suffix, started_by: sharer.name, build, revision, ...worker.comparison_report }, sealed: JSON.stringify(payload) };
  const proxy = http.createServer((req, res) => {
    if (req.url === '/v1/comparisons/checkpoint') {
      req.resume();
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(proof));
      return;
    }
    const upstream = http.request({ host: '127.0.0.1', port: ctx.machine.port, method: req.method, path: req.url, headers: req.headers }, reply => {
      res.writeHead(reply.statusCode, reply.headers); reply.pipe(res);
    });
    upstream.on('error', () => res.destroy());
    req.pipe(upstream);
  });
  await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve));
  try {
    await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: proxy.address().port, secret: ctx.machine.secret } }));
    const published = await machinePost(ctx, '/machine/comparisons', payload);
    expect(published.status, JSON.stringify(published.body)).toBe(200);
    expect(published.body.receipt.entries[0].mockup_status).toBe('available');
  } finally {
    await fs.writeFile(path.join(ctx.state, 'machines.json'), JSON.stringify({ hub: { name: 'hub', address: '127.0.0.1', port: ctx.machine.port, secret: ctx.machine.secret } }));
    await new Promise(resolve => proxy.close(resolve));
  }
  return filename;
}

async function setupSplit(page) {
  const project = path.join(ctx.state, 'split-project');
  const artifacts = path.join(project, 'docs/plans/dark/artifacts');
  await fs.mkdir(artifacts, { recursive: true });
  const route = `<!doctype html><html><head><meta charset="utf-8"><style>
    *{box-sizing:border-box}body{margin:0;background:#fbf4e8;color:#2b2118;font-family:Georgia,serif}
    nav{height:90px;padding:28px 48px;background:#2f5d50;color:#fff;font:700 22px system-ui}
    main{display:flex;gap:50px;padding:80px 65px}section{flex:1}h1{font-size:56px;line-height:1.05;margin:25px 0}
    p{font-size:23px;line-height:1.5}small{font:700 16px system-ui;color:#2f5d50;letter-spacing:.1em}
    .land{flex:1;min-height:360px;border-radius:20px;background:linear-gradient(145deg,#bdd8c6,#386d5c);display:grid;place-items:center;font:180px Georgia;color:#f7e7c3}
  </style></head><body><nav>▲ Trailhead &nbsp;&nbsp; Routes &nbsp;&nbsp; Gear <span style="float:right">Plan a hike</span></nav>
  <main><section><small>THIS WEEKEND</small><h1>Cedar Ridge Loop</h1><p>Eight miles through old-growth cedar with a long, open ridge at the turnaround.</p><small>8.2 MI &nbsp; · &nbsp; 1,450 FT &nbsp; · &nbsp; 4 H</small></section><div class="land">⌁</div></main></body></html>`;
  await fs.writeFile(path.join(artifacts, 'route.html'), route);
  const evening = `<!doctype html><body style="margin:0;background:#1d1636;color:#f1ecff;font:18px system-ui;padding:25px"><b>◐ Lumen</b><span style="float:right">☰</span><h1 style="margin-top:90px;font-size:38px;line-height:1.1">Your evening,<br>made calmer.</h1><div style="height:260px;border-radius:15px;background:linear-gradient(135deg,#e3aa85,#6e60a7)"></div><p style="padding:22px;border-radius:12px;background:#3b315e">Tonight’s routine<br><b>Wind down · 20 min</b></p><p style="padding:22px;border-radius:12px;background:#3b315e">☾ &nbsp; Sleep sounds</p></body>`;
  await fs.writeFile(path.join(artifacts, 'evening.html'), evening);
  await fs.writeFile(path.join(artifacts, 'gear.html'), '<!doctype html><body style="font:28px system-ui;padding:30px"><h1>Gear checklist</h1><p>Water · Layers · Map</p></body>');
  execFileSync('git', ['init', '-q', project]);
  execFileSync('git', ['-C', project, 'add', 'docs']);
  execFileSync('git', ['-C', project, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'Fixture']);
  const made = await ctx.make({ cli: 'claude', project });
  await ctx.patch(made.id, thread => { thread.worktree = project; thread.slug = 'dark'; });
  const cards = [];
  for (const [name, title, width, height] of [['route', 'Route overview', 1200, 680], ['evening', 'Evening routine', 390, 844], ['gear', 'Gear checklist', 390, 844]]) {
    cards.push(await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: name, title, format: 'mockup', width, height }));
  }
  await ctx.patch(made.id, thread => {
    thread.gallery = { versions: [{ id: 'v1', origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: cards.map(card => card.id) }], current: 'v1', publications: {}, recoveries: {}, warning: null };
  });
  ctx.machine.uploadsDir = path.join(ctx.state, 'uploads');
  const uploads = path.join(ctx.machine.uploadsDir, made.id);
  await fs.mkdir(uploads, { recursive: true });
  const image = path.join(uploads, 'built.png');
  await page.setViewportSize({ width: 1200, height: 680 });
  await page.setContent(route.replace('Eight miles through old-growth cedar with a long, open ridge at the turnaround.', 'A scenic eight-mile loop through old-growth cedar.'));
  await page.screenshot({ path: image });
  await page.setViewportSize({ width: 1440, height: 900 });
  const filename = await publishComparison(made, cards[0].id, image);
  const phoneImage = path.join(uploads, 'phone.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.setContent(evening.replace('20 min', '15 min'));
  await page.screenshot({ path: phoneImage });
  await publishComparison(made, cards[1].id, phoneImage, 'phone', { width: 390, height: 844 });
  await page.setViewportSize({ width: 1440, height: 900 });
  return { made, cards, filename, image };
}

async function assertLinked(halves) {
  await expect.poll(() => halves.evaluateAll(nodes => {
    const rects = nodes.map(node => {
      const viewport = node.getBoundingClientRect(), picture = node.querySelector('.picture-stage').getBoundingClientRect();
      return [picture.x - viewport.x, picture.y - viewport.y, Number(node.dataset.zoom)];
    });
    return rects[0].map((value, index) => Math.round(Math.abs(value - rects[1][index]) * 100) / 100);
  }), { intervals: [50] }).toEqual([0, 0, 0]);
  const geometry = await halves.evaluateAll(nodes => nodes.map(node => {
    const viewport = node.getBoundingClientRect(), picture = node.querySelector('img, iframe').getBoundingClientRect();
    return { x: picture.left - viewport.left, y: picture.top - viewport.top, width: picture.width };
  }));
  expect(Math.abs(geometry[0].x - geometry[1].x)).toBeLessThan(2);
  expect(Math.abs(geometry[0].y - geometry[1].y)).toBeLessThan(2);
  expect(Math.abs(geometry[0].width - geometry[1].width)).toBeLessThan(9);
}

test('split shows the stored picture and linked original', { tag: '@firefox' }, async ({ page }) => {
  const { made, filename } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  await expect(dialog.locator('.mockup-split img')).toHaveAttribute('src', new RegExp(filename));
  await expect(dialog.locator('.mockup-split img')).toBeVisible();
  await expect.poll(() => dialog.locator('.mockup-split img').evaluate(img => img.naturalWidth), { intervals: [50] }).toBe(1200);
  await expect(dialog.locator('iframe')).toBeVisible();
  const halves = dialog.locator('.mockup-split .picture-viewport');
  await expect(halves).toHaveCount(2);
  const same = () => assertLinked(halves);
  await same();
  await dialog.getByRole('button', { name: 'Actual size' }).click();
  await same();
  const before = await halves.first().getAttribute('data-tx');
  const box = await halves.first().boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 35, box.y + box.height / 2 + 25); await page.mouse.up();
  await expect(halves.first()).not.toHaveAttribute('data-tx', before);
  await same();
  const beforeWheel = await halves.last().getAttribute('data-ty');
  const right = await halves.last().boundingBox();
  await page.mouse.move(right.x + right.width / 2, right.y + right.height / 2);
  await page.mouse.wheel(0, 35);
  await expect(halves.last()).not.toHaveAttribute('data-ty', beforeWheel);
  await same();
  await halves.last().focus();
  const beforeKey = await halves.last().getAttribute('data-tx');
  await page.keyboard.press('ArrowLeft');
  await expect(halves.last()).not.toHaveAttribute('data-tx', beforeKey);
  await same();
  const scaleBeforePinch = Number(await halves.first().getAttribute('data-zoom'));
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  await finger(halves.first(), 'pointerdown', 1, x - 30, y);
  await finger(halves.first(), 'pointerdown', 2, x + 30, y);
  await finger(halves.first(), 'pointermove', 2, x + 60, y);
  await finger(halves.first(), 'pointerup', 1, x - 30, y);
  await finger(halves.first(), 'pointerup', 2, x + 60, y);
  await expect.poll(async () => Number(await halves.first().getAttribute('data-zoom')), { intervals: [50] }).toBeGreaterThan(scaleBeforePinch);
  await same();
  const beforeButton = Number(await halves.first().getAttribute('data-zoom'));
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await expect.poll(async () => Number(await halves.first().getAttribute('data-zoom')), { intervals: [50] }).toBeGreaterThan(beforeButton);
  await same();
  await dialog.getByRole('button', { name: 'Zoom out' }).click();
  await same();
  await dialog.getByRole('button', { name: 'Fit to view' }).click();
  await expect(dialog.getByRole('button', { name: 'Fit to view' })).toHaveAttribute('aria-pressed', 'true');
  await same();
  await page.setViewportSize({ width: 1100, height: 800 });
  await same();
});

test('all three views keep their toolbar controls visible at each width', async ({ page }) => {
  const { made } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  if (process.env.T8_SHOTS) await setTheme(page, 'dark');
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  for (const width of [1440, 1100, 600, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : width === 1100 ? 800 : 900 });
    for (const view of ['One screen', 'All screens', 'Built vs mockup']) {
      await dialog.getByRole('button', { name: view }).click();
      const boxes = await dialog.locator('.mo-tool').evaluate(node => {
        const r = node.getBoundingClientRect();
        return [...node.querySelectorAll('button')].filter(button => button.getClientRects().length && getComputedStyle(button).visibility !== 'hidden').map(button => {
          const box = button.getBoundingClientRect();
          return { name: button.getAttribute('aria-label') || button.textContent, x: box.x, y: box.y, right: box.right, bottom: box.bottom, left: r.left, top: r.top, limit: r.right, end: r.bottom };
        });
      });
      for (const box of boxes) {
        expect(box.x, `${width} ${view} ${box.name}`).toBeGreaterThanOrEqual(box.left - 1);
        expect(box.right, `${width} ${view} ${box.name}`).toBeLessThanOrEqual(box.limit + 1);
        expect(box.bottom, `${width} ${view} ${box.name}`).toBeLessThanOrEqual(box.end + 1);
      }
      for (let i = 0; i < boxes.length; i += 1) for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i], b = boxes[j];
        expect(a.x < b.right - 1 && a.right > b.x + 1 && a.y < b.bottom - 1 && a.bottom > b.y + 1, `${width} ${view} ${a.name} / ${b.name}`).toBe(false);
      }
      const views = await dialog.locator('.mo-views').boundingBox();
      const zoom = await dialog.locator('.mo-zoom').boundingBox();
      if (width === 390) expect(views.y).toBeLessThan(zoom.y);
      if (width === 1100 && view !== 'All screens') expect(views.y).toBeLessThan(zoom.y);
      if (view === 'Built vs mockup') {
        await expect(dialog.locator('.mo-keys')).toContainText('Arrow keys pan');
        const geometry = await dialog.locator('.mockup-split .picture-viewport').evaluateAll(nodes => nodes.map(node => {
          const box = node.getBoundingClientRect(); return { top: box.top, width: box.width, height: box.height };
        }));
        expect(geometry[0]).toEqual(geometry[1]);
        if (width === 390) {
          await expect(dialog.locator('.mo-title')).toHaveText('Built vs mockup');
          await expect(dialog.locator('.mo-title')).toHaveAttribute('aria-label', 'Built vs mockup · 3 screens');
          await expect(dialog.getByRole('button', { name: 'Comment on mockup' })).toHaveCSS('font-size', '14px');
          expect(await dialog.locator('.mockup-split-hint').evaluate(node => getComputedStyle(node, '::after').content)).toContain('Comments apply to Mockup');
        }
      }
      if (process.env.T8_SHOTS && view === 'Built vs mockup' && [1440, 1100, 390].includes(width)) {
        if (width === 390) {
          await dialog.getByRole('button', { name: 'Choose a screen' }).click();
          await dialog.locator('.mo-rail .mg-item').nth(1).click();
        }
        await expect.poll(() => dialog.locator('.mockup-split img').evaluate(img => img.naturalWidth), { intervals: [50] }).toBe(width === 390 ? 390 : 1200);
        await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
        await page.screenshot({ path: path.join(process.env.T8_SHOTS, `split-dark-${width}.png`) });
      }
    }
  }
  if (process.env.T8_SHOTS) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await dialog.locator('.mo-rail .mg-item').last().click();
    await expect(dialog.getByText('Nothing built to compare yet.')).toBeVisible();
    await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
    await page.screenshot({ path: path.join(process.env.T8_SHOTS, 'split-nothing-built.png') });
    await setTheme(page, 'light');
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    await expect(dialog.locator('.mockup-split img')).toBeVisible();
    await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
    await page.screenshot({ path: path.join(process.env.T8_SHOTS, 'split-light-1440.png') });
  }
});

test('missing built side keeps the mockup and drafts move in both directions', async ({ page }) => {
  const { made } = await setupSplit(page);
  ctx.enrollForSendNow(ctx.lead(made.id));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'One screen' }).click();
  await expect(dialog.locator('iframe')).toBeVisible();
  await dialog.getByRole('button', { name: 'Comment on a spot' }).click();
  await dialog.getByRole('button', { name: 'Place pin at center' }).click();
  await dialog.locator('.spot-text').fill('First draft');
  const pin = dialog.locator('.spot-pin');
  const point = await pin.evaluate(node => ({ left: node.style.left, top: node.style.top }));
  const x = Math.round(parseFloat(point.left) * 1200 / 100), y = Math.round(parseFloat(point.top) * 680 / 100);
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  await expect(dialog.locator('.spot-text')).toHaveValue('First draft');
  await expect(dialog.locator('.mg-stage > .spot-box')).toBeVisible();
  await expect(dialog.locator('.spot-text')).toBeInViewport({ ratio: 1 });
  await expect(dialog.locator('.mockup-split .spot-pin')).toBeVisible();
  expect(await pin.evaluate(node => ({ left: node.style.left, top: node.style.top }))).toEqual(point);
  await dialog.locator('.spot-text').fill('Edited in split');
  await dialog.getByRole('button', { name: 'One screen' }).click();
  await expect(dialog.locator('.spot-text')).toHaveValue('Edited in split');
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  await dialog.locator('.mo-rail .mg-item').last().click();
  await expect(dialog.getByRole('button', { name: 'Built vs mockup' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByText('Nothing built to compare yet.')).toBeVisible();
  await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
  await dialog.locator('.mo-rail .mg-item').first().click();
  await expect(dialog.locator('.spot-text')).toHaveValue('Edited in split');
  expect(await pin.evaluate(node => ({ left: node.style.left, top: node.style.top }))).toEqual(point);
  const sent = page.waitForRequest(request => request.url().endsWith('/messages') && request.method() === 'POST');
  await dialog.getByRole('button', { name: 'Send comment' }).click();
  expect((await sent).postDataJSON()).toEqual({ text: `Comment on mockup "Route overview" (docs/plans/dark/artifacts/route.html, 1200x680) at x=${x}, y=${y}: Edited in split` });
  await dialog.locator('.mockup-split .picture-viewport').first().focus();
  await page.evaluate(() => { location.hash = 'mockups'; });
  await expect(dialog.getByRole('button', { name: 'All screens' })).toBeFocused();
});

test.describe('split media failures', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('late image size refits only while still at Fit', { tag: '@firefox' }, async ({ page }) => {
    const { made, filename } = await setupSplit(page);
    const tall = await page.context().newPage();
    await tall.setViewportSize({ width: 1200, height: 2400 });
    await tall.setContent('<body style="margin:0;background:linear-gradient(#aabbcc,#345)"></body>');
    await tall.screenshot({ path: path.join(ctx.machine.uploadsDir, made.id, filename) });
    await tall.close();
    let release, arrived;
    let held = new Promise(resolve => { arrived = resolve; });
    let gate = new Promise(resolve => { release = resolve; });
    await page.route(`**/files/${filename}*`, async route => { arrived(); await gate; await route.continue(); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    await held;
    const left = dialog.locator('.mockup-split .picture-viewport').first();
    const right = dialog.locator('.mockup-split .picture-viewport').last();
    await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
    const initial = Number(await left.getAttribute('data-zoom'));
    release();
    await expect.poll(async () => Number(await left.getAttribute('data-zoom')), { intervals: [50] }).toBeLessThan(initial);
    await expect(right).toHaveAttribute('data-zoom', await left.getAttribute('data-zoom'));
    await assertLinked(dialog.locator('.mockup-split .picture-viewport'));
    await dialog.getByRole('button', { name: 'One screen' }).click();
    held = new Promise(resolve => { arrived = resolve; });
    gate = new Promise(resolve => { release = resolve; });
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    await held;
    await dialog.getByRole('button', { name: 'Actual size' }).click();
    await expect(left).toHaveAttribute('data-zoom', '1.0000');
    release();
    await expect.poll(() => dialog.locator('.mockup-split img').evaluate(img => img.naturalHeight), { intervals: [50] }).toBe(2400);
    await expect(left).toHaveAttribute('data-zoom', '1.0000');
    await expect(right).toHaveAttribute('data-zoom', '1.0000');
    await assertLinked(dialog.locator('.mockup-split .picture-viewport'));
  });
  test('each side retries independently', async ({ page }) => {
    const { made, cards, filename } = await setupSplit(page);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    let imageReads = 0, mockupReads = 0;
    await page.route(`**/files/${filename}*`, route => {
      imageReads += 1;
      return imageReads === 1 ? route.fulfill({ status: 503 }) : route.continue();
    });
    await page.route(`**/mockups/${cards[0].id}/download`, route => {
      mockupReads += 1;
      return mockupReads === 1 ? route.fulfill({ status: 503 }) : route.continue();
    });
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    const left = dialog.locator('.mockup-split-half').first(), right = dialog.locator('.mockup-split-half').last();
    await expect(left.getByText('Built image unavailable.')).toBeVisible();
    await expect(right.getByText('Mockup unavailable. Please try again.')).toBeVisible();
    await left.getByRole('button', { name: 'Retry' }).click();
    await expect(left.locator('img')).toBeVisible();
    await expect.poll(() => left.locator('img').evaluate(img => img.naturalWidth), { intervals: [50] }).toBeGreaterThan(0);
    await expect(right.getByText('Mockup unavailable. Please try again.')).toBeVisible();
    await right.getByRole('button', { name: 'Retry' }).click();
    await expect(right.locator('iframe')).toBeVisible();
    expect(imageReads).toBe(2);
    expect(mockupReads).toBe(2);
  });
});

test('a newer built picture waits until the shown picture is gone', async ({ page }) => {
  const { made, cards, filename, image } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  const picture = dialog.locator('.mockup-split img');
  await expect.poll(() => picture.evaluate(img => img.naturalWidth), { intervals: [50] }).toBeGreaterThan(0);
  const newer = await publishComparison(made, cards[0].id, image, 'two');
  await expect.poll(async () => {
    const response = await page.request.get(`${ctx.server.url}/api/threads/${made.id}/chat?compact=1&token=${ctx.server.token}`);
    return (await response.json()).gallery_built?.[cards[0].id]?.card?.file;
  }, { intervals: [50] }).toBe(newer);
  await expect(page.locator('.comparison-reply')).toHaveCount(3, { timeout: 20000 });
  await expect(picture).toHaveAttribute('src', new RegExp(filename));
  await ctx.patch(made.id, thread => { thread.cards.find(card => card.file === filename).retracted_at = new Date().toISOString(); });
  await expect(picture).toHaveAttribute('src', new RegExp(newer), { timeout: 20000 });
});

test('the gallery opens the exact built picture after its comparison row leaves the loaded page', async ({ page }) => {
  const { made, filename, image: original } = await setupSplit(page);
  const lines = Array.from({ length: 160 }, (_, i) => ['human', `Later chat message ${i}`, new Date(Date.UTC(2028, 0, 1, 0, 0, i)).toISOString()]);
  await ctx.timedTranscript(made.id, lines);
  const response = await page.request.get(`${ctx.server.url}/api/threads/${made.id}/chat?compact=1&token=${ctx.server.token}`);
  const data = await response.json();
  expect(data.page.rows.some(row => row.comparison)).toBe(false);
  expect(data.page.older).toBeTruthy();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  const image = dialog.locator('.mockup-split img');
  await expect(image).toHaveAttribute('src', new RegExp(filename));
  await expect.poll(() => image.evaluate(node => node.naturalWidth), { intervals: [50] }).toBe(1200);
  const stored = await page.request.get(`${ctx.server.url}/api/threads/${made.id}/files/${filename}?token=${ctx.server.token}`);
  expect(await stored.body()).toEqual(await fs.readFile(original));
});

test('a built-only entry fits at its natural dimensions', async ({ page }) => {
  const { made, cards } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const response = await page.request.get(`${ctx.server.url}/api/threads/${made.id}/chat?compact=1&token=${ctx.server.token}`);
  const built = (await response.json()).gallery_built[cards[0].id];
  delete built.width; delete built.height;
  await page.evaluate(({ built, id }) => {
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;inset:0;width:600px;height:400px;z-index:999;background:white';
    const zoom = document.createElement('div');
    document.body.append(host, zoom);
    window.testSplit = window.WCMockupSplit.create({ host, zoomEl: zoom, built, screen: null, base: '/wheelchair/api/threads/' + id });
  }, { built, id: made.id });
  const image = page.locator('.mockup-split img');
  await expect.poll(() => image.evaluate(node => node.naturalWidth), { intervals: [50] }).toBe(1200);
  await expect(image).toHaveCSS('width', '1200px');
  await expect(page.getByText('No mockup for this screen.')).toBeVisible();
  const viewport = page.locator('.mockup-split .picture-viewport');
  await expect.poll(async () => Number(await viewport.getAttribute('data-zoom')), { intervals: [50] }).toBeCloseTo((300 - 16) / 1200, 3);
  await page.evaluate(() => window.testSplit.destroy());
});

test('comparison built image has the themed preview edge', async ({ page }) => {
  const { made } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  for (const mode of ['dark', 'light']) {
    await setTheme(page, mode);
    const built = page.locator('.comparison-image').first();
    await expect(built).toBeVisible();
    const colours = await built.evaluate(node => {
      const sample = document.createElement('span');
      sample.style.color = 'color-mix(in srgb, var(--dim) 60%, var(--panel-3))';
      node.parentElement.append(sample);
      const values = [getComputedStyle(node).outlineColor, getComputedStyle(sample).color, getComputedStyle(node).outlineWidth];
      sample.remove();
      return values;
    });
    expect(colours[0]).toBe(colours[1]);
    expect(colours[2]).toBe('1px');
  }
});
