'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => {
  ctx = await startWorld({ allowReset: true });
});
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  await signIn(page, ctx);
});
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => {
  await ctx?.close();
});

async function openThread(page, html) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'home.html'), html);
  await ctx.patch(made.id, (t) => {
    t.worktree = worktree;
    t.slug = 'dark';
  });
  const card = await ctx.post(made.id, {
    kind: 'diagram',
    plan: 'dark',
    graph: 'home',
    title: 'Home',
    format: 'mockup',
    width: 390,
    height: 844,
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  return `/wheelchair/api/threads/${made.id}/mockups/${card.id}/download`;
}
async function mount(page, href) {
  return page.evaluate(async (url) => {
    const result = await window.WCMockupHtml.load({ draftKey: 'fixture', htmlHref: url });
    if (result.state !== 'ok') return result.state;
    const frame = document.createElement('iframe');
    frame.id = 'test-frame';
    frame.setAttribute('sandbox', '');
    frame.style.cssText = 'position:fixed;z-index:99999;top:0;left:0;width:500px;height:300px';
    frame.srcdoc = result.html;
    document.body.append(frame);
    return result.state;
  }, href);
}

test('safe links retain targets and block outside navigation', { tag: '@firefox' }, async ({ page, context }) => {
  const outside = [];
  await page.route('https://outside.invalid/**', (route) => {
    outside.push(route.request().url());
    return route.abort();
  });
  const href = await openThread(
    page,
    `<!DOCTYPE html><style>body{margin:0} #panel{margin-top:500px} #panel:target{color:rgb(1, 2, 3)}</style><a id="jump" href="  #panel">jump</a><a id="outside" href="https://outside.invalid/" target="_blank" ping="https://outside.invalid/" download>outside</a><img width="20" height="20" usemap="#m" src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="><map name="m"><area id="area" shape="rect" coords="0,0,20,20" href="HtTpS://outside.invalid/" target="_blank" ping="https://outside.invalid/" download></map><svg width="100" height="30"><a id="svg" xlink:href="https://outside.invalid/" target="_blank" ping="https://outside.invalid/" download><rect width="100" height="30"/></a></svg><div id="panel">panel</div>`,
  );
  expect(await mount(page, href)).toBe('ok');
  const frame = page.frameLocator('#test-frame');
  await expect(frame.locator('html')).toHaveCSS('touch-action', 'pan-x pan-y');
  await frame.locator('#jump').click();
  await expect(frame.locator('#panel')).toHaveCSS('color', 'rgb(1, 2, 3)');
  expect(await frame.locator('#panel').evaluate((el) => el.matches(':target'))).toBe(true);
  expect(await frame.locator('#panel').evaluate(() => scrollY)).toBeGreaterThan(0);
  const pages = context.pages().length;
  for (const selector of ['#outside', '#area', '#svg']) {
    for (const options of [{}, { modifiers: ['Control'] }, { button: 'middle' }]) {
      await frame.locator('#jump').evaluate(() => scrollTo(0, 0));
      await frame.locator(selector === '#area' ? 'img[usemap]' : selector).click({ ...options, force: true });
      await page.evaluate(async () => {
        await (await fetch(location.href, { cache: 'no-store' })).text();
      });
      expect(await frame.locator('#panel').evaluate((el) => el.matches(':target'))).toBe(true);
      expect(outside).toEqual([]);
    }
  }
  expect(context.pages()).toHaveLength(pages);
  await expect(frame.locator('#outside')).toHaveAttribute('href', 'javascript:void 0');
  await expect(frame.locator('#area')).toHaveAttribute('href', 'javascript:void 0');
  await expect(frame.locator('#svg')).toHaveAttribute('xlink:href', 'javascript:void 0');
  for (const selector of ['#outside', '#area', '#svg'])
    for (const attr of ['target', 'ping', 'download']) await expect(frame.locator(selector)).not.toHaveAttribute(attr, /.*/);
});

test('downloaded hostile HTML stays inert and preserves its doctype', { tag: '@firefox' }, async ({ page }) => {
  const outside = [];
  await page.route('https://outside.invalid/**', async (route) => {
    outside.push(route.request().url());
    await route.abort();
  });
  const href = await openThread(
    page,
    `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd"><meta http-equiv="refresh" content="0;url=https://outside.invalid/refresh"><script>parent.postMessage('ran','*')</script><link rel="stylesheet" href="https://outside.invalid/style"><style>@font-face{font-family:bad;src:url(https://outside.invalid/font)} body{font-family:bad}</style><img src="https://outside.invalid/image"><p id="proof">safe</p>`,
  );
  await page.evaluate(() => {
    window.addEventListener('message', (e) => {
      if (e.data === 'ran') document.body.dataset.scriptRan = 'yes';
    });
  });
  expect(await mount(page, href)).toBe('ok');
  await expect(page.frameLocator('#test-frame').locator('#proof')).toHaveText('safe');
  expect(await page.locator('#test-frame').getAttribute('srcdoc')).toMatch(/^<!DOCTYPE html PUBLIC "-\/\/W3C/);
  expect(await page.locator('#test-frame').getAttribute('srcdoc')).not.toMatch(/http-equiv="refresh"/i);
  expect(await page.locator('body').getAttribute('data-script-ran')).toBeNull();
  expect(outside).toEqual([]);
  expect(await page.evaluate(() => window.WCMockupHtml.prepare('<p>no doctype</p>').startsWith('<!'))).toBe(false);
  const links = await page.evaluate(() => window.WCMockupHtml.prepare('<A HREF=" #">x</A><a href="">y</a><a>z</a>'));
  expect(links).toContain('href="about:srcdoc#"');
  expect(links).toContain('href="javascript:void 0"');
  expect(links).toContain('<a>z</a>');
});

test('load tracks confirmed gone by original and clears it on success', async ({ page }) => {
  await openThread(page, '<p>fixture</p>');
  let status = 200;
  await page.route('**/test-mockup-load', async (route) => {
    if (status === 0) await route.abort();
    else await route.fulfill({ status, contentType: 'text/html', body: '<p>ok</p>' });
  });
  const load = () => page.evaluate(() => window.WCMockupHtml.load({ draftKey: 'key', htmlHref: '/test-mockup-load' }));
  expect((await load()).state).toBe('ok');
  status = 503;
  expect((await load()).state).toBe('failed');
  status = 0;
  expect((await load()).state).toBe('failed');
  status = 404;
  expect((await load()).state).toBe('gone');
  status = 503;
  expect((await load()).state).toBe('gone');
  expect(await page.evaluate(() => window.WCMockupHtml.isGone({ draftKey: 'other', htmlHref: '/test-mockup-load' }))).toBe(false);
  status = 200;
  expect((await load()).state).toBe('ok');
  status = 410;
  expect((await load()).state).toBe('gone');
  status = 200;
  expect((await load()).state).toBe('ok');
  status = 503;
  expect((await load()).state).toBe('failed');
});

test('preparation rewrites links inside nested templates and exposes preparation errors', async ({ page }) => {
  await openThread(page, '<p>fixture</p>');
  const result = await page.evaluate(() =>
    window.WCMockupHtml.prepare(
      '<template><template><a href="HtTpS://outside.invalid" target="_blank" ping="/ping" download>link</a></template></template>',
    ),
  );
  expect(result).toContain('href="javascript:void 0"');
  expect(result).not.toMatch(/target=|ping=|download=/);
  await page.route('**/test-prepare-fault', (route) => route.fulfill({ body: '<p>ok</p>' }));
  const error = await page.evaluate(async () => {
    const original = DOMParser.prototype.parseFromString;
    DOMParser.prototype.parseFromString = () => {
      throw new Error('preparation fault');
    };
    try {
      await window.WCMockupHtml.load({ draftKey: 'fault', htmlHref: '/test-prepare-fault' });
      return '';
    } catch (e) {
      return e.message;
    } finally {
      DOMParser.prototype.parseFromString = original;
    }
  });
  expect(error).toBe('preparation fault');
});
