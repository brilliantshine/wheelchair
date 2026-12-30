#!/usr/bin/env node
'use strict';
const { root, options, workspace, seed, signIn, playwright } = require('./common');
async function main() {
  const args = options(['--base', '--head', '--loads', '--repo']);
  const loads = Number(args['--loads'] || 15);
  if (!args['--base'] || !args['--head'] || !Number.isInteger(loads) || loads < 1) throw Error('usage: c1-load-time.js --base <commit> --head <commit> [--loads 15] [--repo path]');
  const work = workspace(args['--repo'] || root);
  try {
    const sides = [];
    for (const name of ['base', 'head']) {
      const clone = work.clone(args[`--${name}`], name);
      const ctx = await work.world(clone, `${name}-data`);
      sides.push({ name, ctx, made: await seed(ctx, 30), times: [] });
    }
    const browser = work.browser(await playwright.chromium.launch());
    for (let n = 0; n <= loads; n++) for (const side of sides) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
      try {
        await signIn(context, side.ctx);
        const page = await context.newPage();
        await page.addInitScript(() => {
          new MutationObserver(() => { if (document.querySelector('#chat > [data-key]') && window.firstChatRow === undefined) window.firstChatRow = performance.now(); }).observe(document, { childList: true, subtree: true });
        });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Network.enable');
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: 60, downloadThroughput: 10_000_000 / 8, uploadThroughput: 10_000_000 / 8 });
        await page.goto(`${side.ctx.server.url}/app/thread?id=${side.made.id}`, { waitUntil: 'commit' });
        await page.locator('#chat > [data-key]').first().waitFor({ state: 'attached', timeout: 30000 });
        const ms = await page.evaluate(() => window.firstChatRow);
        console.log(`${side.name} ${n ? `load ${n}` : 'warm-up'}: ${ms.toFixed(1)} ms`);
        if (n) side.times.push(ms);
      } finally { await context.close(); }
    }
    const median = values => { const a = [...values].sort((x, y) => x - y); const i = Math.floor(a.length / 2); return a.length % 2 ? a[i] : (a[i - 1] + a[i]) / 2; };
    const base = median(sides[0].times), head = median(sides[1].times), difference = head - base;
    console.log(`base median: ${base.toFixed(1)} ms\nhead median: ${head.toFixed(1)} ms\ndifference: ${difference.toFixed(1)} ms`);
    if (difference > 100) throw Error('head median is more than 100 ms slower');
  } finally { await work.cleanup(); }
}
main().catch(e => { console.error(e.stack); process.exitCode = 1; });
