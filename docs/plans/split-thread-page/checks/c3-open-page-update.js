#!/usr/bin/env node
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { root, options, git, workspace, seed, signIn, playwright, startServer, api } = require('./common');
async function main() {
  const args = options(['--base', '--head', '--repo']);
  if (!args['--base'] || !args['--head']) throw Error('usage: c3-open-page-update.js --base <commit> --head <commit> [--repo path]');
  const repo = args['--repo'] || root;
  const head = git('-C', repo, 'rev-parse', '--verify', `${args['--head']}^{commit}`);
  const work = workspace(repo);
  try {
    const dir = work.clone(args['--base'], 'checkout');
    const ctx = await work.world(dir, 'data');
    const made = await seed(ctx, 0);
    const browser = work.browser(await playwright.chromium.launch());
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await signIn(context, ctx);
    const page = await context.newPage(); page.setDefaultTimeout(15000);
    const errors = [], requested = new Set();
    page.on('pageerror', e => errors.push(e.stack));
    page.on('request', r => { if (r.resourceType() === 'script') requested.add(new URL(r.url()).pathname); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await page.locator('#chat').getByText('A first chat message').waitFor();
    await page.evaluate(() => { window.updateCheckMarker = 'same page'; });
    const port = ctx.server.port;
    await ctx.server.stop(); ctx.server = null;
    git('-C', dir, 'checkout', '--detach', head);
    ctx.server = await startServer({ cwd: dir, port, cacheRoot: ctx.cache, stateDir: ctx.state });
    const posted = await api(ctx, `/threads/${made.id}/messages`, { method: 'POST', body: { text: 'After restart', client_id: 'update-check', intent: 'next' } });
    assert.equal(posted.status, 202, JSON.stringify(posted.body));
    await page.locator('#chat').getByText('After restart').waitFor({ timeout: 30000 });
    assert.equal(await page.evaluate(() => window.updateCheckMarker), 'same page', 'page reloaded before update arrived');
    console.log('open page displayed the new message without reloading');
    const html = fs.readFileSync(path.join(dir, 'viewer/pages/thread.html'), 'utf8');
    const scripts = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["'][^>]*>/gi)].map(m => new URL(m[1], `${ctx.server.url}/app/thread`).pathname);
    assert.ok(scripts.length, 'no script addresses found in head thread.html');
    requested.clear();
    await page.reload();
    await page.locator('#chat').getByText('After restart').waitFor();
    for (const script of scripts) assert.ok(requested.has(script), `head script was not requested: ${script}`);
    assert.deepEqual(errors, [], errors.join('\n'));
    console.log(`reload requested all ${scripts.length} head HTML scripts and displayed chat; no page errors`);
  } finally { await work.cleanup(); }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
