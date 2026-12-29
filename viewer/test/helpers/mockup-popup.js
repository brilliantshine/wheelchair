'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { expect } = require('@playwright/test');
const http = require('node:http');
const { execFileSync } = require('node:child_process');
const { machinePost } = require('./app');

async function popupFixture(ctx, page, html) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'popup-fixture');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'one.html'), html);
  await fs.writeFile(path.join(dir, 'two.html'), '<h1>Second screen</h1>');
  await ctx.patch(made.id, (t) => {
    t.worktree = worktree;
    t.slug = 'dark';
  });
  const cards = [];
  for (const name of ['one', 'two'])
    cards.push(
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: name, title: name, format: 'mockup', width: 390, height: 300 }),
    );
  await ctx.patch(made.id, (t) => {
    t.gallery = {
      versions: [
        { id: 'v1', origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: cards.map((card) => card.id) },
      ],
      current: 'v1',
      publications: {},
      recoveries: {},
      warning: null,
    };
  });
  return { made, cards };
}

async function openOneScreen(page) {
  await page.getByRole('button', { name: '▣ Mockups' }).click();
  const views = page.locator('.mo-dialog .mo-views');
  if (await views.isVisible()) await views.getByRole('button', { name: 'One screen' }).click();
}


const popupVp = (page) => page.locator('.mo-dialog .picture-viewport');
const popupState = (page) => popupVp(page).evaluate((el) => ({ k: Number(el.dataset.zoom), x: Number(el.dataset.tx), y: Number(el.dataset.ty), w: el.clientWidth, h: el.clientHeight }));
const popupSettled = (page) => page.evaluate(async () => { await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); });
// A synthetic touch pointer dispatched on the element the finger is on, as the picture-zoom spec does.
async function finger(target, type, id, x, y) {
  await target.evaluate((el, p) => el.dispatchEvent(new PointerEvent(p.type, {
    bubbles: true, cancelable: true, pointerType: 'touch', pointerId: p.id, isPrimary: p.id === 1,
    clientX: p.x, clientY: p.y, button: p.type === 'pointermove' ? -1 : 0, buttons: p.type === 'pointerup' ? 0 : 1,
  })), { type, id, x, y });
}

const setTheme = async (page, mode) => {
  await page.evaluate(async (mode) => {
    const url = '/wheelchair/api/settings/theme'; const now = await (await fetch(url)).json();
    const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'default', mode, accent: null, revision: now.revision }) });
    if (!response.ok) throw new Error(await response.text());
  }, mode);
  await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
};
// The point of the original under client coordinates (the 1px frame border sits outside the declared size).
const originalAt = (page, p) => page.locator('.mo-dialog iframe').evaluate((el, a) => {
  const r = el.getBoundingClientRect(); const k = (r.width - 2 * (r.width / el.offsetWidth)) / el.clientWidth;
  const scale = r.width / el.offsetWidth;
  return { x: Math.round((a.p.x - r.left - scale) / scale), y: Math.round((a.p.y - r.top - scale) / scale), scale, k };
}, { p });


function splitFixture(ctx) {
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

  return { setupSplit, publishComparison };
}

module.exports = { splitFixture, popupFixture, openOneScreen, popupVp, popupState, popupSettled, finger, setTheme, originalAt };
