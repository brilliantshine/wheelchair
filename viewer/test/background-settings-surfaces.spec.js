'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

// Which matches are hidden or have no opaque ancestor. Found and measured in one step in the
// page: blocks repaint as answers arrive, and a node held across a repaint is detached, so its
// styles read as empty.
const bareSurfaces = (page, selector) => page.evaluate((css) => {
  const visibleOnly = css.endsWith(':visible');
  const shown = (element) => {
    const box = element.getBoundingClientRect();
    return box.width > 0 && box.height > 0 && getComputedStyle(element).visibility !== 'hidden';
  };
  const solid = (element) => {
    for (let node = element; node && node !== document.body; node = node.parentElement) {
      if (!/^rgb\(/.test(getComputedStyle(node).backgroundColor)) continue;
      let opaque = true;
      for (let parent = node; parent && parent !== document.body; parent = parent.parentElement) {
        if (Number(getComputedStyle(parent).opacity) !== 1) opaque = false;
      }
      if (opaque) return true;
    }
    return false;
  };
  const found = [...document.querySelectorAll(css.replace(/:visible$/, ''))].filter((element) => !visibleOnly || shown(element));
  return found.filter((element) => !shown(element) || !solid(element)).map((element) => element.outerHTML.slice(0, 120));
}, selector);

// Everything a person reads or uses in the column.
const CONTENT = ['h1', 'h2', 'h3', 'p', 'span', 'strong', 'label', 'button', 'input', 'select', 'textarea', 'a']
  .map((tag) => `.settings .panel ${tag}`).join(', ') + ':visible';

// The panels each category is made of. Every selector must match something.
const section = (block) => `.catview > .block[data-block="${block}"] > .models > section`;
const LEAD = '.catview > .cat-lead-group';
const OWNERS = {
  you: [LEAD, '.writing', section('diagrams'), section('enter'), '.theme-editor', '.background-editor'],
  providers: [LEAD, '.models.accounts'],
  usage: [LEAD, section('balancing')],
  models: [LEAD, section('ladders'), section('tiers'), section('escalation'), section('assistants')],
  leads: [LEAD],
  threads: [LEAD, section('lead-names')],
  behavior: [LEAD],
  'shared-tools': [LEAD],
  linear: [LEAD],
  updates: [LEAD],
};
// What used to be boxed by itself and now sits in its group's panel.
const NESTED = {
  you: ['.cat-head', `${LEAD} .models > section`, '.writing > div:first-child', '.writing > section', '.writing > .actions', '.theme-head', '.background-editor > div:first-child'],
  providers: ['.cat-head', '.harnesses', '.harnesses > div:first-child', '.models.accounts > div:first-child', '.prov-group'],
  usage: ['.cat-head', '.models.usage', '.models.usage > div:first-child'],
  models: ['.cat-head', `${LEAD} .models > section`],
  leads: ['.cat-head', `${LEAD} .models > section`],
  threads: ['.cat-head', `${LEAD} .models > section`],
  behavior: ['.cat-head', '.tpl-list', '.tpl-edit'],
  'shared-tools': ['.cat-head', '.pt.pt-shared', '.pt-shared .pt-picker', '.pt-shared .pt-keys'],
  linear: ['.cat-head'],
  updates: ['.cat-head', `${LEAD} .models > section`],
};
// A one-line heading and the panel it belongs to.
const HEADINGS = {
  you: [['.theme-head h2', '.theme-editor'], ['.background-editor h2', '.background-editor']],
  providers: [['.harnesses h2', LEAD], ['.models.accounts h2', '.models.accounts']],
};

const owners = (page, selector) => page.evaluate((css) => [...document.querySelectorAll(css)]
  .filter((el) => el.getBoundingClientRect().height > 0)
  .map((el) => {
    const s = getComputedStyle(el);
    return { solid: /^rgb\(/.test(s.backgroundColor), padding: s.padding, radius: s.borderRadius };
  }), selector);

// Whether the heading lies inside the panel with nothing between them painting its own box.
const sharesPanel = (page, [heading, panel]) => page.evaluate(([h, p]) => {
  const node = document.querySelector(h);
  const owner = node?.closest(p.replace('.catview > ', ''));
  if (!owner) return false;
  for (let el = node; el !== owner; el = el.parentElement) {
    if (getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)') return false;
  }
  const a = node.getBoundingClientRect(); const b = owner.getBoundingClientRect();
  return a.top >= b.top && a.bottom <= b.bottom && a.left >= b.left && a.right <= b.right;
}, [heading, panel]);

const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

async function checkPanels(page, key) {
  for (const selector of OWNERS[key]) {
    await expect(page.locator(selector).first(), selector).toBeVisible();
    for (const style of await owners(page, selector)) {
      expect(style, `${key}: ${selector} is one padded, rounded, solid panel`).toEqual({ solid: true, padding: '14px 16px', radius: '14px' });
    }
  }
  for (const selector of NESTED[key]) {
    const found = page.locator(selector);
    await expect(found.first(), selector).toBeAttached();
    for (let i = 0; i < await found.count(); i++) await expect(found.nth(i), `${key}: ${selector} has no box of its own`).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  }
  for (const pair of HEADINGS[key] || []) expect(await sharesPanel(page, pair), `${pair[0]} sits in ${pair[1]}`).toBe(true);
  expect(await bareSurfaces(page, CONTENT), `${key}: content needs an opaque ancestor above the decorative image`).toEqual([]);
  await expect(page.locator('.background-layer')).toHaveCSS('opacity', '1');
  await expect(page.locator('.settings .panel')).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  expect(await noSideScroll(page), `${key}: no sideways scroll`).toBe(true);
}

async function setBackground(page) {
  await page.goto(`${ctx.server.url}/app/settings#you`);
  await expect.poll(() => page.evaluate(() => window.wcBackground.current().metadata !== null)).toBe(true);
  await page.getByLabel('Choose background image').setInputFiles({ name: 'quadrants.png', mimeType: 'image/png', buffer: await fs.readFile(path.join(__dirname, 'fixtures/background-browser/quadrants.png')) });
  await expect(page.locator('.background-layer img')).toHaveCount(1);
  await page.getByLabel('Visibility').fill('100');
  await page.locator('.background-editor').getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.locator('.background-editor').getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.wcBackground.current().available)).toBe(true);
}

for (const [name, viewport] of [['desktop', { width: 1280, height: 850 }], ['phone', { width: 390, height: 844 }]]) {
  test(`all Settings categories group content in solid panels with clear gutters on ${name}`, async ({ page }, testInfo) => {
    const phone = name === 'phone';
    await page.setViewportSize({ width: 1280, height: 850 });
    await setBackground(page);
    await page.setViewportSize(viewport);
    if (phone) {
      await page.goto(`${ctx.server.url}/app/settings`);
      const root = page.locator('.cat-root');
      await expect(root).toBeVisible();
      expect(await owners(page, '.cat-root')).toEqual([{ solid: true, padding: '14px 16px', radius: '14px' }]);
      for (const selector of ['.cat-root > h1', '.cat-root > .lede']) await expect(page.locator(selector)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
      await expect(page.locator('.cat-link')).toHaveCount(Object.keys(OWNERS).length);
      expect(await bareSurfaces(page, CONTENT)).toEqual([]);
      expect(await noSideScroll(page)).toBe(true);
    }
    for (const key of Object.keys(OWNERS)) {
      if (phone) {
        await page.locator(`.cat-link[data-category="${key}"]`).click();
        await expect(page.locator('.settings .back')).toBeVisible();
        expect(await bareSurfaces(page, '.settings .back')).toEqual([]);
      } else {
        await page.locator(`#sections a[data-section="${key}"]`).click();
        await expect(page.locator(`#sections a[data-section="${key}"]`)).toHaveAttribute('aria-current', 'page');
      }
      await expect(page.locator(`.catview[data-category="${key}"]`)).toBeVisible();
      // Wait out the loading states, so the settled content is what gets checked.
      await expect(page.locator('.catview .waiting')).toHaveCount(0);
      if (key === 'shared-tools') {
        await expect(page.locator('.pt-shared .pt-addkey')).toBeVisible();
        await expect(page.locator('.pt-shared > p.hint[role="status"]')).toHaveCSS('display', 'none');
      }
      if (key === 'linear') await expect(page.getByRole('heading', { name: 'Signed-in workspaces' })).toBeVisible();
      // The update status loads without a .waiting marker; its subtitle shows once it has answered.
      if (key === 'updates') await expect(page.locator('[data-block="updates"] .status-sub').first()).toBeVisible();
      await checkPanels(page, key);
      if (key === 'behavior') {
        await expect(page.locator('.cat-lead-group .tpl')).toHaveCSS('margin', '0px');
        const spill = await page.evaluate(() => {
          const group = document.querySelector('.cat-lead-group').getBoundingClientRect();
          return [...document.querySelectorAll('.tpl, .tpl-list, .tpl-edit')].filter((el) => {
            const box = el.getBoundingClientRect();
            return box.left < group.left || box.right > group.right || box.bottom > group.bottom;
          }).map((el) => el.className);
        });
        expect(spill, 'template panes stay inside their panel').toEqual([]);
      }
      await page.screenshot({ path: testInfo.outputPath(`settings-${key}.png`) });
      if (phone) await page.locator('.settings .back').click();
    }
  });
}

// Answers project discovery and holds each Project tools read until released.
async function stubProjectTools(page) {
  const reads = [];
  await page.route('**/wheelchair/api/new-thread*', (route) => route.fulfill({ json: {
    machine: 'hub', machines: ['hub'], default_folder: '/tmp', saved: [], found: [{ name: 'alpha', path: '/tmp/proj-alpha' }], previous: [] } }));
  await page.route('**/wheelchair/api/project-tools/read', async (route) => {
    await new Promise((release) => reads.push(release));
    await route.fulfill({ json: {
      mode: 'tools', notice: 'A notice about this project.', repo: 'o/n', default_branch: 'main',
      token: { project: '/tmp/proj-alpha', baseline: { repo: 'o/n', source_state: 'ok', branch: 'main', mode: '100644', oid: 'abc' }, key_revision: 1 },
      source: { state: 'ok', reason: null, document: { mcpServers: { db: { command: 'npx', args: ['db-mcp'] } } } },
      checks: {}, file_warnings: ['A warning about the tools file.'], keys: [], references: {}, reserved: { exact: [], prefixes: [] },
      waiting: [], waiting_error: null,
    } });
  });
  return reads;
}

for (const [name, viewport] of [['desktop', { width: 1280, height: 850 }], ['phone', { width: 390, height: 844 }]]) {
  test(`Projects Settings tab groups Project tools panels during loading and after read on ${name}`, async ({ page }) => {
    const phone = name === 'phone';
    const reads = await stubProjectTools(page);
    await page.setViewportSize({ width: 1280, height: 850 });
    await setBackground(page);
    await page.setViewportSize(viewport);
    await page.goto(`${ctx.server.url}/app/projects`);
    await expect.poll(() => page.evaluate(() => document.documentElement.classList.contains('background-active'))).toBe(true);
    if (phone) {
      await expect.poll(() => page.locator('#project-picker option').evaluateAll((opts) => opts.some((o) => o.textContent.includes('alpha')))).toBe(true);
      const val = await page.locator('#project-picker option').evaluateAll((opts) => opts.find((o) => o.textContent.includes('alpha'))?.value);
      await page.locator('#project-picker').selectOption(val);
    } else {
      await page.locator('.side-row', { hasText: 'alpha' }).click();
    }
    await page.locator('#tab-settings').click();
    await expect(page.locator('#panel-settings')).toBeVisible();
    await expect(page.locator('.proj-tools .pt-view > .hint')).toHaveText('Reading the project…');
    expect(await owners(page, '.proj-tools .pt-view > .hint')).toEqual([{ solid: true, padding: '14px 16px', radius: '14px' }]);
    await expect.poll(() => reads.length).toBe(1);
    reads.shift()();
    await expect(page.locator('.proj-tools .pt-view .pt-keys')).toBeVisible();
    for (const selector of ['.proj-head', '.proj-verify', '.proj-tools .pt-head-group', '.proj-tools .pt-view > :not(:empty)']) {
      await expect(page.locator(selector).first(), selector).toBeVisible();
      for (const style of await owners(page, selector)) {
        expect(style, `${name}: ${selector} is one padded, rounded, solid panel`).toEqual({ solid: true, padding: '14px 16px', radius: '14px' });
      }
    }
    for (const clear of ['.home-main', '.proj-tools .pt', '.proj-tools .pt-view']) {
      await expect(page.locator(clear), `${name}: ${clear} stays transparent`).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    }
    expect(await noSideScroll(page), `${name}: no sideways scroll`).toBe(true);
  });
}
