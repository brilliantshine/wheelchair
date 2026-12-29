#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { root, options, workspace, seed, signIn, playwright, card } = require('./common');
async function main() {
  const args = options(['--head', '--browser', '--repo']);
  const engine = args['--browser'] || 'webkit';
  if (!args['--head'] || !['webkit', 'chromium'].includes(engine)) throw Error('usage: c2-webkit.js --head <commit> [--browser webkit|chromium] [--repo path]');
  const work = workspace(args['--repo'] || root);
  try {
    const dir = work.clone(args['--head'], 'head');
    const ctx = await work.world(dir, 'data');
    const made = await seed(ctx, 0);
    const worktree = path.join(work.tmp, 'mockup-worktree');
    const graphs = path.join(worktree, 'docs/plans/dark/graphs');
    fs.mkdirSync(graphs, { recursive: true });
    fs.writeFileSync(path.join(graphs, 'home.html'), '<h1>Mockup home</h1>');
    const file = path.join(ctx.state, 'threads', `${made.id}.json`);
    const stored = JSON.parse(fs.readFileSync(file));
    const deadline = Date.now() + 10000;
    while (!ctx.machine.sessions.has(made.sessions[0].name) && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
    const session = ctx.machine.sessions.get(made.sessions[0].name);
    assert.ok(session, `machine did not start the lead session: ${made.sessions[0].name}; machine has ${[...ctx.machine.sessions.keys()]}; made ${JSON.stringify(made)}`);
    session.worktree = worktree;
    stored.worktree = worktree; stored.slug = 'dark';
    fs.writeFileSync(file, JSON.stringify(stored, null, 2));
    const first = await card(ctx, made.id, made.sessions[0].name, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Earlier mockup', format: 'mockup', width: 390, height: 844 });
    assert.equal(first.status, 202, JSON.stringify(first.body));
    const posted = await card(ctx, made.id, made.sessions[0].name, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 390, height: 844 });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    const withCard = JSON.parse(fs.readFileSync(file));
    withCard.worktree = worktree; withCard.slug = 'dark';
    withCard.gallery = { versions: [{ id: 'v1', origin: 'publication', result_id: 'r1', created_at: new Date().toISOString(), members: [posted.body.id] }], current: 'v1', publications: {}, recoveries: {}, warning: null };
    fs.writeFileSync(file, JSON.stringify(withCard, null, 2));
    let browser;
    try { browser = work.browser(await playwright[engine].launch()); }
    catch (e) { if (engine === 'webkit') { console.error(e.stack); process.exitCode = 2; return; } throw e; }
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await signIn(context, ctx);
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    const errors = [];
    page.on('pageerror', e => errors.push(`page error: ${e.stack}`));
    // The page got these 404s before the split.
    const known404Paths = ['project-lead-schedules', 'try'].map(route => `/wheelchair/api/threads/${made.id}/${route}`);
    const responses = [];
    const consoleErrors = [];
    page.on('response', r => {
      responses.push({ url: r.url(), status: r.status() });
      if (['script', 'stylesheet'].includes(r.request().resourceType()) && r.status() !== 200) errors.push(`asset returned ${r.status()}: ${r.url()}`);
      else if (r.status() >= 400 && !(r.status() === 404 && known404Paths.includes(new URL(r.url()).pathname))) errors.push(`resource returned ${r.status()}: ${r.url()}`);
    });
    page.on('console', m => { if (m.type() === 'error') consoleErrors.push({ text: m.text(), location: m.location().url }); });
    page.on('requestfailed', r => errors.push(`failed resource: ${r.url()}: ${r.failure()?.errorText}`));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('#chat > [data-key]').first().waitFor();
    await page.locator('#chat .card-diagram').first().waitFor();
    console.log('chat and card visible');
    await page.locator('#msg').fill('Draft survives reload');
    await page.reload();
    await page.waitForFunction(() => document.querySelector('#msg')?.value === 'Draft survives reload');
    console.log('draft survived reload');
    await page.getByRole('button', { name: '▣ Mockups' }).click();
    const popup = page.locator('.mo-dialog');
    await popup.waitFor();
    const views = popup.locator('.mo-views');
    if (await views.isVisible()) await views.getByRole('button', { name: 'One screen' }).click();
    await popup.locator('iframe').waitFor();
    const viewport = popup.locator('.picture-viewport');
    const before = await viewport.evaluate(el => [el.dataset.tx, el.dataset.ty]);
    const box = await viewport.boundingBox();
    for (const [type, x, y] of [['pointerdown', 0, 0], ['pointermove', 45, 35], ['pointerup', 45, 35]]) {
      await viewport.evaluate((el, p) => el.dispatchEvent(new PointerEvent(p.type, { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 1, isPrimary: true, clientX: p.x, clientY: p.y, button: p.type === 'pointermove' ? -1 : 0, buttons: p.type === 'pointerup' ? 0 : 1 })), { type, x: box.x + box.width / 2 + x, y: box.y + box.height / 2 + y });
    }
    const after = await viewport.evaluate(el => [el.dataset.tx, el.dataset.ty]);
    assert.notDeepEqual(after, before, 'mockup did not move');
    await popup.locator('.mo-close').click();
    await popup.waitFor({ state: 'hidden' });
    const available = new Map();
    for (const response of responses) {
      if (response.status === 404 && known404Paths.includes(new URL(response.url).pathname)) available.set(response.url, (available.get(response.url) || 0) + 1);
    }
    const missingLocation = [];
    for (const entry of consoleErrors) {
      const failedResource = /failed to load resource|load failed/i.test(entry.text);
      if (failedResource && !entry.location) { missingLocation.push(entry); continue; }
      if (failedResource && entry.location && known404Paths.includes(new URL(entry.location).pathname) && available.get(entry.location) > 0) {
        available.set(entry.location, available.get(entry.location) - 1);
        console.log(`allowed console error: ${entry.text} ${entry.location}`);
      } else errors.push(`console error: ${entry.text} ${entry.location}`);
    }
    for (const entry of missingLocation) {
      const match = [...available].find(([, count]) => count > 0);
      if (match) { available.set(match[0], match[1] - 1); console.log(`allowed console error without location: ${entry.text} (404 ${match[0]})`); }
      else errors.push(`console error without location: ${entry.text}`);
    }
    assert.deepEqual(errors, [], errors.join('\n'));
    console.log('mockup opened, moved and closed; no page, console or script errors');
  } finally { await work.cleanup(); }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
