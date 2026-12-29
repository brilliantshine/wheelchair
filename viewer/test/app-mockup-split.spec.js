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

async function publishComparison(made, member, image, suffix = 'one', size = { width: 1200, height: 680 }, extras = []) {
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
  for (const extra of extras) if (extra.screenshot.file) await fs.copyFile(image, path.join(ctx.machine.uploadsDir, made.id, extra.screenshot.file));
  const payload = { version: 1, thread_id: made.id, local_run_id: run, checkpoint_id: 'checkpoint-' + suffix, result_id: 'result-' + suffix, sharing_session: sharer.name,
    shared_at: Date.now(), sequence: 1, order: 0,
    entries: [{ id: 'entry', screen: 'First', screenshot: { file: filename, ...size }, mockup: { member_id: member } }, ...extras] };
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
  expect(Math.abs(geometry[0].x - geometry[1].x)).toBeLessThan(0.5);
  expect(Math.abs(geometry[0].y - geometry[1].y)).toBeLessThan(0.5);
  expect(Math.abs(geometry[0].width - geometry[1].width)).toBeLessThan(0.5);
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
      if (width === 1440 || (width >= 600 && view === 'All screens')) expect(Math.abs(views.y - zoom.y)).toBeLessThan(1);
      if ((width === 1100 || width === 600) && view !== 'All screens') {
        const [prev, name, next, comment] = await Promise.all(['.mo-prev', '.mo-name', '.mo-next', '.mo-spot-host'].map(selector => dialog.locator(selector).boundingBox()));
        expect(prev.x).toBeLessThan(name.x);
        expect(name.x).toBeLessThan(next.x);
        expect(next.x).toBeLessThan(views.x);
        for (const box of [name, next, views]) expect(Math.abs((box.y + box.height / 2) - (prev.y + prev.height / 2))).toBeLessThan(2);
        expect(zoom.y).toBeGreaterThan(prev.y + prev.height - 1);
        expect(comment.x).toBeGreaterThan(zoom.x);
        expect(Math.abs((comment.y + comment.height / 2) - (zoom.y + zoom.height / 2))).toBeLessThan(2);
      }
      if (width === 390) {
        expect(views.y).toBeLessThan(zoom.y);
        if (view !== 'All screens') {
          const picker = await dialog.locator('.mo-picker').boundingBox();
          const comment = await dialog.locator('.mo-spot-host').boundingBox();
          expect(Math.abs(picker.y - zoom.y)).toBeLessThan(3);
          expect(comment.y).toBeGreaterThan(zoom.y);
          if (view === 'One screen') expect(Math.abs((await dialog.locator('.mo-modes').boundingBox()).y - comment.y)).toBeLessThan(3);
        }
      }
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
          await expect(dialog.locator('.mockup-split .picture-hint')).toHaveText('Comments apply to Mockup');
        }
      }

    }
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

test('built movement refreshes comment placement and the single live hint', async ({ page }) => {
  const { made } = await setupSplit(page);
  ctx.enrollForSendNow(ctx.lead(made.id));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  const hint = dialog.locator('.mockup-split .picture-hint');
  await expect(hint).toHaveCount(1);
  await expect(hint).toHaveText('Scroll or drag to move · pinch to zoom');
  await dialog.getByRole('button', { name: 'Comment on mockup' }).click();
  await expect(hint).toContainText('mark a spot or area');
  const center = dialog.getByRole('button', { name: 'Place pin at center' });
  const mark = dialog.locator('.mp-center');
  await expect(center).toBeEnabled();
  await dialog.getByRole('button', { name: 'Actual size' }).click();
  const left = dialog.locator('.mockup-split .picture-viewport').first();
  const verifyCenter = async () => {
    const inside = await dialog.locator('.mockup-split .picture-viewport').last().evaluate(node => {
      const v = node.getBoundingClientRect(), f = node.querySelector('iframe').getBoundingClientRect();
      return v.left + v.width / 2 >= f.left && v.left + v.width / 2 < f.right && v.top + v.height / 2 >= f.top && v.top + v.height / 2 < f.bottom;
    });
    if (inside) { await expect(center).toBeEnabled(); await expect(mark).not.toHaveClass(/off/); }
    else { await expect(center).toBeDisabled(); await expect(mark).toHaveClass(/off/); }
  };
  await verifyCenter();
  await dialog.getByRole('button', { name: 'Zoom in' }).click();
  await verifyCenter();
  const box = await left.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 40); await page.mouse.up();
  await verifyCenter();
  await page.mouse.wheel(0, 90);
  await verifyCenter();
  await left.focus();
  for (let i = 0; i < 25; i += 1) await page.keyboard.press('ArrowLeft');
  await expect(center).toBeDisabled();
  await expect(mark).toHaveClass(/off/);
  await dialog.getByRole('button', { name: 'Fit to view' }).click();
  await expect(center).toBeEnabled();
  await expect(mark).not.toHaveClass(/off/);
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(hint).toHaveText('Comments apply to Mockup');
  await dialog.getByRole('button', { name: 'Comment on mockup' }).click();
  await expect(hint).toContainText('mark a spot or area');
});

test('changing a screen retains canvas or control focus', async ({ page }) => {
  const { made, cards } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  const next = dialog.getByRole('button', { name: 'Next', exact: false });
  await next.click();
  await expect(next).toBeFocused();
  const left = dialog.locator('.mockup-split .picture-viewport').first();
  await left.focus();
  await page.evaluate(id => { location.hash = 'mockups-' + id; }, cards[0].id);
  await expect(dialog.locator('.picture-viewport:focus')).toHaveCount(1);
});

test.describe('split media failures', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('late image size refits only while still at Fit', { tag: '@firefox' }, async ({ page }) => {
    const { made, filename } = await setupSplit(page);
    const tall = await page.context().newPage();
    await tall.setViewportSize({ width: 1200, height: 2400 });
    await tall.setContent('<body style="margin:0;background:linear-gradient(#aabbcc,#345)"></body>');
    await tall.screenshot({ path: path.join(ctx.machine.uploadsDir, made.id, filename) });
    await tall.setViewportSize({ width: 390, height: 1688 });
    await tall.screenshot({ path: path.join(ctx.machine.uploadsDir, made.id, '0-wc-comparison-phone.png') });
    await tall.close();
    let release, arrived;
    let held = new Promise(resolve => { arrived = resolve; });
    let gate = new Promise(resolve => { release = resolve; });
    await page.route(`**/files/${filename}*`, async route => { arrived(); await gate; const response = await route.fetch(); await route.fulfill({ response, headers: { ...response.headers(), 'cache-control': 'no-store' } }); });
    let holdPhone = false;
    await page.route('**/files/0-wc-comparison-phone.png*', async route => { if (!holdPhone) return route.abort(); arrived(); await gate; return route.continue(); });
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
    held = new Promise(resolve => { arrived = resolve; });
    gate = new Promise(resolve => { release = resolve; });
    holdPhone = true;
    await dialog.locator('.mo-rail .mg-item').nth(1).click();
    await held;
    await dialog.getByRole('button', { name: 'Actual size' }).click();
    await expect(left).toHaveAttribute('data-zoom', '1.0000');
    release();
    await expect.poll(() => dialog.locator('.mockup-split img').evaluate(img => img.naturalHeight), { intervals: [50] }).toBe(1688);
    await expect(left).toHaveAttribute('data-zoom', '1.0000');
    await expect(right).toHaveAttribute('data-zoom', '1.0000');
    await assertLinked(dialog.locator('.mockup-split .picture-viewport'));
  });
  test('each side retries independently', async ({ page }) => {
    const { made, cards, filename } = await setupSplit(page);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    let imageReads = 0, mockupReads = 0;
    const imageUrls = [];
    let releaseMockup;
    const mockupGate = new Promise(resolve => { releaseMockup = resolve; });
    await page.route(`**/files/${filename}*`, route => {
      imageReads += 1;
      imageUrls.push(route.request().url());
      return imageReads === 1 ? route.fulfill({ status: 503 }) : route.continue();
    });
    await page.route(`**/mockups/${cards[0].id}/download`, async route => {
      mockupReads += 1;
      if (mockupReads === 1) { await mockupGate; return route.fulfill({ status: 503 }); }
      return route.continue();
    });
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    const left = dialog.locator('.mockup-split-half').first(), right = dialog.locator('.mockup-split-half').last();
    await expect(left.getByText('Built image unavailable.')).toBeVisible();
    await expect(left.locator('img')).toBeHidden();
    await expect(right.getByText('Loading mockup…')).toBeVisible();
    const loading = await right.locator('.mp-message').evaluate(node => { const a = node.getBoundingClientRect(), b = node.parentElement.getBoundingClientRect(); return [Math.abs(a.x + a.width / 2 - b.x - b.width / 2), Math.abs(a.y + a.height / 2 - b.y - b.height / 2)]; });
    expect(loading[0]).toBeLessThan(0.5);
    expect(loading[1]).toBeLessThan(0.5);
    releaseMockup();
    await expect(right.getByText('Mockup unavailable. Please try again.')).toBeVisible();
    const placement = await right.locator('.mp-message').evaluate(node => { const a = node.getBoundingClientRect(), b = node.parentElement.getBoundingClientRect(); return [Math.abs(a.x + a.width / 2 - b.x - b.width / 2), Math.abs(a.y + a.height / 2 - b.y - b.height / 2)]; });
    expect(placement[0]).toBeLessThan(0.5);
    expect(placement[1]).toBeLessThan(0.5);
    await left.getByRole('button', { name: 'Retry' }).click();
    await expect(left.locator('img')).toBeVisible();
    await expect.poll(() => left.locator('img').evaluate(img => img.naturalWidth), { intervals: [50] }).toBeGreaterThan(0);
    await expect(right.getByText('Mockup unavailable. Please try again.')).toBeVisible();
    await right.getByRole('button', { name: 'Retry' }).click();
    await expect(right.locator('iframe')).toBeVisible();
    expect(imageReads).toBe(2);
    expect(new URL(imageUrls[0]).search).toBe('');
    expect(new URL(imageUrls[1]).searchParams.has('retry')).toBe(true);
    expect(mockupReads).toBe(2);
  });
});

test.describe('built rechecks', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('closing the split cancels a recheck that is still due', async ({ page }) => {
    const { made, cards, filename, image } = await setupSplit(page);
    await page.clock.install();
    let checks = 0;
    await page.route(`**/files/${filename}*`, route => {
      if (route.request().resourceType() === 'fetch') checks += 1;
      return route.continue();
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    await expect(dialog.locator('.mockup-split img')).toBeVisible();
    await publishComparison(made, cards[0].id, image, 'pending');
    const first = page.waitForResponse(response => response.url().includes('/files/' + filename) && response.request().resourceType() === 'fetch');
    await page.clock.runFor(5000);
    await first;
    await expect.poll(() => checks, { intervals: [50] }).toBe(1);
    await dialog.getByRole('button', { name: 'One screen' }).click();
    await page.clock.runFor(30000);
    expect(checks).toBe(1);
  });
  test('checks at most once per interval and catches a later withdrawal', async ({ page }) => {
    const { made, cards, filename, image } = await setupSplit(page);
    await page.clock.install();
    let checks = 0;
    await page.route(`**/files/${filename}*`, route => {
      if (route.request().resourceType() === 'fetch') checks += 1;
      return route.continue();
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    const picture = dialog.locator('.mockup-split img');
    await expect.poll(() => picture.evaluate(img => img.naturalWidth), { intervals: [50] }).toBeGreaterThan(0);
    const newer = await publishComparison(made, cards[0].id, image, 'two');
    const firstCheck = page.waitForResponse(response => response.url().includes('/files/' + filename) && response.request().resourceType() === 'fetch');
    await page.clock.runFor(5000);
    await firstCheck;
    await expect(page.locator('.comparison-reply')).toHaveCount(3);
    await expect.poll(() => checks, { intervals: [50] }).toBe(1);
    await page.clock.runFor(10000);
    expect(checks).toBe(1);
    await expect(picture).toHaveAttribute('src', new RegExp(filename));
    await ctx.patch(made.id, thread => { thread.cards.find(card => card.file === filename).retracted_at = new Date().toISOString(); });
    const withdrawal = page.waitForResponse(response => response.url().includes('/files/' + filename) && response.request().resourceType() === 'fetch');
    await page.clock.runFor(16000);
    await withdrawal;
    await expect(picture).toHaveAttribute('src', new RegExp(newer));
    expect(checks).toBe(2);
    await dialog.getByRole('button', { name: 'One screen' }).click();
    await page.clock.runFor(30000);
    expect(checks).toBe(2);
  });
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
  const { made, cards, image: capture } = await setupSplit(page);
  await publishComparison(made, cards[0].id, capture, 'natural', { width: 1200, height: 680 }, [
    { id: 'natural', screen: 'Natural size', screenshot: { file: '0-wc-comparison-natural-extra.png' } },
  ]);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').filter({ hasText: 'Natural size' });
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Next', exact: false }).click();
  const image = dialog.locator('.mockup-split img');
  await expect.poll(() => image.evaluate(node => node.naturalWidth), { intervals: [50] }).toBe(1200);
  await expect(image).toHaveCSS('width', '1200px');
  await expect(dialog.getByText('No mockup for this screen.')).toBeVisible();
  await expect(dialog.locator('.mockup-split .picture-hint')).toHaveText('Scroll or drag to move · pinch to zoom');
  const viewport = dialog.locator('.mockup-split .picture-viewport');
  const expected = await viewport.evaluate(node => { const img = node.querySelector('img'); return Math.min(1, (node.clientWidth - 16) / (img.naturalWidth + 2), (node.clientHeight - 16) / (img.naturalHeight + 2)); });
  await expect.poll(async () => Number(await viewport.getAttribute('data-zoom')), { intervals: [50] }).toBeCloseTo(expected, 3);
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


test('comparison picture opens its own built and mockup together', async ({ page }) => {
  const { made, filename } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const comparison = page.locator('.mgroup-comparison').first();
  await expect(comparison.locator('.mockup-preview-link')).toBeAttached();
  await comparison.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-split img')).toHaveAttribute('src', new RegExp(filename));
  await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Version history' })).toBeHidden();
});


test('comparison set keeps an entry without a mockup in split and All screens', async ({ page }) => {
  const { made, cards, image } = await setupSplit(page);
  const file = '0-wc-comparison-unpaired-extra.png';
  await publishComparison(made, cards[0].id, image, 'unpaired', { width: 1200, height: 680 }, [
    { id: 'unpaired', screen: 'No design', screenshot: { file, width: 1200, height: 680 } },
  ]);
  const requests = [];
  await page.clock.install();
  page.on('request', request => { if (request.url().includes('/unpaired/download')) requests.push(request.url()); });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const comparison = page.locator('.mgroup-comparison').filter({ hasText: 'No design' });
  await expect(comparison.locator('.mockup-preview-link')).toBeAttached();
  await comparison.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Next', exact: false }).click();
  await expect(dialog.locator('.mockup-split img')).toHaveAttribute('src', new RegExp(file));
  await expect(dialog.locator('.mockup-split-half').last()).toContainText('No mockup for this screen.');
  await ctx.post(made.id, { kind: 'artifact', plan: 'dark', artifact: 'gear', title: 'Poll marker', format: 'mockup', width: 390, height: 844 });
  await page.clock.runFor(5000);
  await expect(page.locator('.gallery-history summary')).toContainText('2');
  await expect(dialog.locator('.mockup-split-half').last()).toContainText('No mockup for this screen.');
  await expect(dialog.locator('.mo-spot-host button')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Files', exact: true }).click();
  await expect(dialog.getByText('Download HTML', { exact: true })).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'All screens' }).click();
  const tile = dialog.locator('.mockup-board-tile').filter({ hasText: 'No mockup for this screen.' });
  await expect(tile).toBeVisible();
  await expect(tile).toHaveClass(/is-missing/);
  await expect(tile).not.toHaveClass(/is-gone/);
  await expect(tile.locator('.mockup-board-picture')).toHaveCSS('cursor', 'default');
  expect(await tile.locator('.mockup-board-picture').evaluate(node => getComputedStyle(node).backgroundColor)).toBe(await page.evaluate(() => {
    const sample = document.createElement('div'); sample.style.background = 'var(--panel-3)'; document.body.append(sample);
    const color = getComputedStyle(sample).backgroundColor; sample.remove(); return color;
  }));
  expect(requests).toEqual([]);
  await expect(dialog.getByRole('button', { name: 'Open screen No design' })).toBeDisabled();
  await expect(dialog.getByText('Download HTML', { exact: true })).toHaveAttribute('aria-disabled', 'true');
  await expect(dialog.getByRole('button', { name: 'Download PNG' })).toBeDisabled();
});

test('comparison picture and action presses choose the available view', async ({ page }) => {
  const { made, cards, image } = await setupSplit(page);
  await publishComparison(made, cards[0].id, image, 'presses', { width: 1200, height: 680 }, [
    { id: 'no-built', screen: 'No built', screenshot: { unavailable: 'not captured' }, mockup: { member_id: cards[1].id } },
    { id: 'no-mockup', screen: 'No mockup', screenshot: { file: '0-wc-comparison-presses-extra.png', width: 1200, height: 680 } },
  ]);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').filter({ hasText: 'No built' });
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.mockup-preview-link').click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
  await page.keyboard.press('Escape');
  await group.getByRole('link', { name: 'Open full size — Built' }).click();
  await expect(page.locator('dialog.ip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.ip')).toHaveCount(0);
  await group.getByRole('link', { name: 'Open full size — Mockup' }).click();
  await expect(dialog.locator('.mockup-split')).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'One screen' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await group.getByRole('button', { name: /No built/ }).click();
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.mockup-preview-link').click();
  await expect(dialog.locator('.mockup-split')).toHaveCount(0);
  await expect(dialog.locator('iframe')).toBeVisible();
  await page.keyboard.press('Escape');
  await group.getByRole('button', { name: /No mockup/ }).click();
  await group.locator('.comparison-open').click();
  await expect(page.locator('dialog.ip')).toBeVisible();
});

test('modified and middle comparison picture presses reach their picture pages', async ({ page }) => {
  const { made } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').first();
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  for (const selector of ['.comparison-open', '.mockup-preview-link']) {
    for (const options of [{ modifiers: ['Control'] }, { button: 'middle' }]) {
      const [opened] = await Promise.all([page.context().waitForEvent('page'), group.locator(selector).click(options)]);
      await opened.waitForURL('**/picture?**');
      expect(new URL(opened.url()).searchParams.get('view')).toBe(selector === '.comparison-open' ? 'image' : 'mockup');
      await opened.close();
    }
  }
});

test('legacy image card pictures open the pair and its actions stay separate', async ({ page }) => {
  const { made, image } = await setupSplit(page);
  const legacyImage = path.join(path.dirname(image), '1-legacy.png');
  await fs.copyFile(image, legacyImage);
  const card = await ctx.post(made.id, { kind: 'image', path: legacyImage, title: 'Legacy pair', mockup: { artifact: 'route', width: 1200, height: 680 } });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const pair = page.locator(`[data-card="${card.id}"]`);
  const dialog = page.locator('.mo-dialog');
  for (const selector of ['.card-image', '.mockup-preview-link']) {
    await pair.locator(selector).click();
    await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
    await expect(dialog.locator('.mockup-split img')).toBeVisible();
    await page.keyboard.press('Escape');
  }
  await pair.locator('.image-half').first().getByRole('link', { name: 'Open full size' }).click();
  await expect(page.locator('dialog.ip')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog.ip')).toHaveCount(0);
  await pair.locator('.image-half').last().getByRole('link', { name: 'Open full size' }).click();
  await expect(dialog.locator('.mockup-split')).toHaveCount(0);
  await expect(dialog.locator('iframe')).toBeVisible();
  await page.keyboard.press('Escape');
  for (const selector of ['.image-part a', '.mockup-preview-link']) {
    for (const options of [{ modifiers: ['Control'] }, { button: 'middle' }]) {
      const [opened] = await Promise.all([page.context().waitForEvent('page'), pair.locator(selector).click(options)]);
      await opened.waitForURL('**/picture?**');
      await opened.close();
    }
  }
});

test('a published comparison keeps its original through another delivery and marks a changed entry unavailable', async ({ page }) => {
  const { made, cards, filename, image } = await setupSplit(page);
  await page.clock.install();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').first();
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-split iframe')).toBeVisible();
  const old = dialog.locator('.mockup-split img');
  await expect(old).toHaveAttribute('src', new RegExp(filename));
  await publishComparison(made, cards[0].id, image, 'later');
  await page.clock.runFor(5000);
  await expect(page.locator('.comparison-reply')).toHaveCount(3);
  await expect(old).toHaveAttribute('src', new RegExp(filename));
  await ctx.patch(made.id, thread => {
    const group = thread.comparison_groups.find(item => item.entries.some(entry => entry.built?.card === thread.cards.find(card => card.file === filename)?.id));
    group.entries[0].mockup.width += 1;
    thread.cards.find(card => card.file === filename).retracted_at = new Date().toISOString();
  });
  await page.clock.runFor(5000);
  await expect(dialog.locator('.mockup-split-half').first()).toContainText('Built image unavailable.');
  await expect(dialog.locator('.mp-veil')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Comment on mockup' })).toBeDisabled();
});

test('archive removal disables the comparison built picture and clears it from an open split', async ({ page }) => {
  const { made } = await setupSplit(page);
  await page.clock.install();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').first();
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-split img')).toBeVisible();
  await ctx.patch(made.id, thread => { thread.archived = true; thread.branch = 'HEAD'; thread.kept_files = []; });
  await page.clock.runFor(5000);
  await expect(dialog.locator('.mockup-split-half').first()).toContainText('Built image unavailable.');
  await page.keyboard.press('Escape');
  await expect(group.locator('.comparison-open')).toHaveCount(0);
});

test('a retracted unpaired entry becomes withdrawn without selecting its neighbor', async ({ page }) => {
  const { made, cards, image } = await setupSplit(page);
  await publishComparison(made, cards[0].id, image, 'withdrawn', { width: 1200, height: 680 }, [
    { id: 'withdrawn', screen: 'Withdrawn entry', screenshot: { file: '0-wc-comparison-withdrawn-extra.png', width: 1200, height: 680 } },
  ]);
  await page.clock.install();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').filter({ hasText: 'Withdrawn entry' });
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Next', exact: false }).click();
  await expect(dialog.getByText('No mockup for this screen.')).toBeVisible();
  await ctx.patch(made.id, thread => {
    thread.comparison_groups.find(group => group.entries.some(entry => entry.id === 'withdrawn')).entries.find(entry => entry.id === 'withdrawn').retracted_at = new Date().toISOString();
  });
  await page.clock.runFor(5000);
  await expect(dialog.getByText('This screen is no longer available.', { exact: false })).toBeVisible();
  await expect(dialog.locator('.mo-name')).toHaveText('Withdrawn entry');
  await dialog.getByRole('button', { name: 'All screens' }).click();
  const tile = dialog.locator('.mockup-board-tile').filter({ hasText: 'This screen is no longer available' });
  await expect(tile).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Open screen Withdrawn entry' })).toBeDisabled();
});

test.describe('split focus while a screen loads', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a failed address load does not make a later Retry take canvas focus', async ({ page }) => {
    const { made, cards } = await setupSplit(page);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    await dialog.locator('.mockup-split .picture-viewport').first().focus();
    await page.route(`**/mockups/${cards[2].id}/download`, route => route.fulfill({ status: 503 }), { times: 1 });
    await page.evaluate(id => { location.hash = 'mockups-' + id; }, cards[2].id);
    const retry = dialog.getByRole('button', { name: 'Retry' });
    await expect(retry).toBeVisible();
    await retry.click();
    await expect(dialog.locator('iframe')).toBeVisible();
    await expect(dialog.locator('.picture-viewport:focus')).toHaveCount(0);
  });
  test('moving focus during a held address load is respected when it finishes', async ({ page }) => {
    const { made, cards } = await setupSplit(page);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
    const dialog = page.locator('.mo-dialog');
    await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
    await dialog.locator('.mockup-split .picture-viewport').first().focus();
    let release, arrive;
    const held = new Promise(resolve => { arrive = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(`**/mockups/${cards[2].id}/download`, async route => { arrive(); await gate; await route.continue(); });
    await page.evaluate(id => { location.hash = 'mockups-' + id; }, cards[2].id);
    await held;
    const files = dialog.getByRole('button', { name: 'Files', exact: true });
    await files.focus();
    release();
    await expect(dialog.locator('iframe')).toBeVisible();
    await expect(files).toBeFocused();
  });
});

test('switching from either canvas to split retains the pressed button focus', { tag: '@firefox' }, async ({ page }) => {
  const { made } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  for (const view of ['All screens', 'One screen']) {
    await dialog.getByRole('button', { name: view }).click();
    await dialog.locator('.picture-viewport').first().focus();
    const split = dialog.getByRole('button', { name: 'Built vs mockup' });
    await split.dispatchEvent('click');
    await expect(split).toBeFocused();
  }
});

test('comparison navigation and downloads use the selected entry', async ({ page }) => {
  const { made, cards, image } = await setupSplit(page);
  const second = '0-wc-comparison-navigation-extra.png';
  await publishComparison(made, cards[0].id, image, 'navigation', { width: 1200, height: 680 }, [
    { id: 'second', screen: 'Evening', screenshot: { file: second, width: 390, height: 844 }, mockup: { member_id: cards[1].id } },
  ]);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const group = page.locator('.mgroup-comparison').filter({ hasText: 'Evening' });
  await group.getByRole('button', { name: /Evening/ }).click();
  await expect(group.locator('.mockup-preview-link')).toBeAttached();
  await group.locator('.comparison-open').click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-split img')).toHaveAttribute('src', new RegExp(second));
  await expect(dialog.locator('.mo-rail .mg-item[aria-current="true"]')).toContainText('Evening');
  await dialog.getByRole('button', { name: 'Prev', exact: false }).click();
  await expect(dialog.locator('.mo-rail .mg-item[aria-current="true"]')).toContainText('First');
  await dialog.getByRole('button', { name: 'Next', exact: false }).click();
  await expect(dialog.locator('.mockup-split img')).toHaveAttribute('src', new RegExp(second));
  await dialog.getByRole('button', { name: 'All screens' }).click();
  await expect(dialog.locator('.mockup-board-tile')).toHaveCount(2);
  await dialog.getByRole('button', { name: 'Files', exact: true }).click();
  const html = dialog.getByRole('link', { name: 'Download HTML' });
  await expect(html).toHaveAttribute('href', /\/comparison\/[^/]+\/second\/download$/);
  const downloaded = page.waitForEvent('download');
  await html.click();
  expect(await fs.readFile(await (await downloaded).path(), 'utf8')).toContain('Your evening');
  const pngRequest = page.waitForRequest(request => /\/comparison\/[^/]+\/second\/mockup$/.test(new URL(request.url()).pathname));
  const pngDownload = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Download PNG' }).click();
  await pngRequest;
  expect((await pngDownload).suggestedFilename()).toBe('Evening.png');
  await page.setViewportSize({ width: 390, height: 844 });
  await dialog.getByRole('button', { name: 'Choose a screen' }).click();
  await dialog.locator('.mo-rail .mg-item').first().click();
  await expect(dialog.locator('.mockup-board-tile.is-selected')).toHaveAttribute('aria-label', 'First');
});

test.describe('comparison pictures while loading', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('a mockup preview still loading does not disable the split on the built picture', async ({ page }) => {
    const { made } = await setupSplit(page);
    let release, arrive;
    const held = new Promise(resolve => { arrive = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route('**/comparison/*/entry/mockup', async route => { arrive(); await gate; await route.continue(); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const group = page.locator('.mgroup-comparison').first();
    await held;
    await group.locator('.comparison-open').click();
    await expect(page.locator('.mo-dialog .mockup-split')).toBeVisible();
    release();
    await expect(page.locator('.mo-dialog .mockup-split iframe')).toBeVisible();
  });
  test('an available built picture still loading does not disable the split', async ({ page }) => {
    const { made, filename } = await setupSplit(page);
    let release, arrive;
    const held = new Promise(resolve => { arrive = resolve; });
    const gate = new Promise(resolve => { release = resolve; });
    await page.route(`**/files/${filename}*`, async route => { arrive(); await gate; await route.continue(); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const group = page.locator('.mgroup-comparison').first();
    await held;
    await expect(group.locator('.mockup-preview-link')).toBeAttached();
    await group.locator('.mockup-preview-link').click();
    await expect(page.locator('.mo-dialog .mockup-split')).toBeVisible();
    release();
    await expect.poll(() => page.locator('.mo-dialog .mockup-split img').evaluate(img => img.naturalWidth), { intervals: [50] }).toBeGreaterThan(0);
  });
});

test.describe('legacy card unavailable sides', () => {
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  test('an unavailable mockup leaves its built picture in the image popup', async ({ page }) => {
    const { made, image } = await setupSplit(page);
    const legacy = path.join(path.dirname(image), '1-missing-mockup.png');
    await fs.copyFile(image, legacy);
    const card = await ctx.post(made.id, { kind: 'image', path: legacy, title: 'Missing mockup', mockup: { artifact: 'route', width: 1200, height: 680 } });
    await page.route('**/artifact-html?**', route => route.fulfill({ status: 404, body: 'Gone' }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const picture = page.locator(`[data-card="${card.id}"] .card-image`);
    await expect(picture).toBeVisible();
    await picture.click();
    await expect(page.locator('dialog.ip')).toBeVisible();
    await expect(page.locator('.mo-dialog')).toHaveCount(0);
  });
  test('an unavailable built picture leaves its mockup in One screen', async ({ page }) => {
    const { made, image } = await setupSplit(page);
    const legacy = path.join(path.dirname(image), '1-missing-built.png');
    await fs.copyFile(image, legacy);
    const card = await ctx.post(made.id, { kind: 'image', path: legacy, title: 'Missing built', mockup: { artifact: 'route', width: 1200, height: 680 } });
    await page.route('**/files/1-missing-built.png', route => route.abort());
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const pair = page.locator(`[data-card="${card.id}"]`);
    await expect.poll(() => pair.locator('.card-image').evaluate(img => img.complete && img.naturalWidth === 0), { intervals: [50] }).toBe(true);
    await pair.locator('.mockup-preview-link').click();
    await expect(page.locator('.mo-dialog iframe')).toBeVisible();
    await expect(page.locator('.mo-dialog .mockup-split')).toHaveCount(0);
  });
});

test('split labels align and the note uses the dim theme color', async ({ page }) => {
  const { made } = await setupSplit(page);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await page.getByRole('button', { name: 'Mockups', exact: false }).first().click();
  const dialog = page.locator('.mo-dialog');
  await dialog.getByRole('button', { name: 'Built vs mockup' }).click();
  const labels = await dialog.locator('.mockup-split-label').evaluateAll(nodes => nodes.map(node => {
    const range = document.createRange(); range.selectNodeContents(node.firstChild);
    return { top: range.getBoundingClientRect().top, color: getComputedStyle(node).color };
  }));
  expect(Math.abs(labels[0].top - labels[1].top)).toBeLessThan(1);
  await expect(dialog.locator('.mockup-split-note')).toHaveCSS('color', labels[1].color);
});

test('an archived legacy card does not offer an image that was not kept', async ({ page }) => {
  const { made, image } = await setupSplit(page);
  const legacy = path.join(path.dirname(image), '1-archived.png');
  await fs.copyFile(image, legacy);
  const card = await ctx.post(made.id, { kind: 'image', path: legacy, title: 'Archived legacy', mockup: { artifact: 'route', width: 1200, height: 680 } });
  await page.clock.install();
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  let pair = page.locator(`[data-card="${card.id}"]`);
  await pair.locator('.card-image').click();
  const dialog = page.locator('.mo-dialog');
  await expect(dialog.locator('.mockup-split img')).toBeVisible();
  await ctx.patch(made.id, thread => { thread.archived = true; thread.branch = 'HEAD'; thread.kept_files = []; });
  await page.clock.runFor(5000);
  await expect(dialog.locator('.mockup-split-half').first()).toContainText('Built image unavailable.');
  await page.keyboard.press('Escape');
  pair = page.locator(`[data-card="${card.id}"]`);
  await expect(pair.locator('.card-image')).toHaveCount(0);
  await expect(pair).toContainText('Image removed when the thread was archived');
  await pair.locator('.mockup-preview-link').click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.mockup-split')).toHaveCount(0);
});
