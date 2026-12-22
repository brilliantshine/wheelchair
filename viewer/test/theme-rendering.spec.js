'use strict';

// Theme rendering across the signed-in pages (docs/plans/theme-options, Spec §7.4): the saved
// theme applied by the real hub, readable contrast on the accent-coloured parts, the graph viewer and its
// PNG export (docs/plans/graph-viewer-theme, Spec §4.2), and what the theme leaves alone (terminal,
// sign-in).
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { terminalMachine } = require('./helpers/app-terminal-machine');

const EMERALD = '#10b981';
const LIGHT_BG = 'rgb(246, 247, 249)';
const DARK_TERM = 'rgb(12, 14, 16)';
const FLOW = path.join(__dirname, 'fixtures/canonical.json');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => {
  await ctx.reset();
  await page.addInitScript(installColorHelpers);
  await signIn(page, ctx);
});
test.afterEach(async ({ page }) => {
  // Firefox throws NS_BINDING_ABORTED when a polled route is mid-flight, so the page stops polling first.
  await page.goto('about:blank').catch(() => {});
  await page.unrouteAll({ behavior: 'ignoreErrors' }).catch(() => {});
});

// Colour maths run in the page, so every number comes from what the browser computed.
function installColorHelpers() {
  const parse = (value) => {
    const text = String(value).trim();
    if (text.startsWith('#')) return [1, 3, 5].map((i) => parseInt(text.slice(i, i + 2), 16)).concat(1);
    const n = (text.match(/[\d.]+/g) || []).map(Number);
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1];
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const luminance = (c) => {
    const [r, g, b] = c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => { const x = luminance(a); const y = luminance(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  // The colour actually behind an element: every background up the tree, composited.
  const behind = (node) => {
    const layers = [];
    for (let n = node; n; n = n.parentElement) {
      const c = parse(getComputedStyle(n).backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) break;
    }
    return layers.reverse().reduce((under, top) => over(top, under), [255, 255, 255, 1]);
  };
  window.__color = { parse, over, ratio, behind, luminance };
}

// A polled re-render can detach the element mid-read (empty computed colour), so such a read is retried.
async function textContrast(locator) {
  let contrast;
  await expect.poll(async () => {
    contrast = await locator.evaluate((n) => {
      if (!n.isConnected) return null;
      const { parse, over, ratio, behind } = window.__color;
      const bg = behind(n);
      return ratio(over(parse(getComputedStyle(n).color), bg), bg);
    });
    return Number.isFinite(contrast);
  }).toBe(true);
  return contrast;
}
const cssVar = (page, name) => page.evaluate((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
const rgbOf = (page, color) => page.evaluate((c) => { const [r, g, b] = window.__color.parse(c); return `rgb(${r}, ${g}, ${b})`; }, color);

async function setTheme(page, theme) {
  return page.evaluate(async (next) => {
    const url = '/wheelchair/api/settings/theme';
    const now = await (await fetch(url, { cache: 'no-store' })).json();
    const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ preset: 'default', mode: 'light', accent: null, ...next, revision: now.revision }) });
    if (!response.ok) throw new Error(`theme ${response.status} ${await response.text()}`);
    return response.json();
  }, theme);
}
// Waits until the page has painted the theme the hub holds now.
async function themed(page, saved) {
  await expect.poll(() => page.evaluate(() => window.wcTheme?.current().metadata?.revision)).toBe(saved.revision);
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', saved.mode);
}
async function open(page, route, saved) {
  await page.goto(`${ctx.server.url}${route}`);
  await themed(page, saved);
}

// A thread with a plan folder, a mockup card, a graph card, a question card, code in the chat and a lead mid-turn.
async function seedThread(page) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const plan = path.join(worktree, 'docs/plans/dark');
  await fs.mkdir(path.join(plan, 'graphs'), { recursive: true });
  await fs.writeFile(path.join(plan, 'PLAN.md'), '# Theme plan\n\nRead [the idea](IDEA.md).\n');
  await fs.writeFile(path.join(plan, 'IDEA.md'), '# Idea\n');
  await fs.writeFile(path.join(plan, 'graphs/home.html'), '<body style="margin:0;background:#def"><h1>Mockup home</h1></body>');
  await fs.copyFile(FLOW, path.join(plan, 'graphs/flow.json'));
  await ctx.timedTranscript(made.id, [
    ['human', 'Please add themes.', '2026-01-01T10:00:00.000Z'],
    ['assistant', 'Like this:\n\n```\nnpm run theme\n```\n\nand `inline`.', '2026-01-01T10:01:00.000Z'],
  ]);
  await ctx.patch(made.id, (t) => {
    t.worktree = worktree; t.slug = 'dark'; t.lead_name = 'Juniper'; t.title = 'Theme thread';
    for (const s of t.sessions) if (s.role === 'lead') { s.live = true; s.ready = true; s.turn_ended = false; }
  });
  const mockup = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'home', title: 'Home mockup', format: 'mockup', width: 600, height: 400 });
  const graph = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'Flow', format: 'graph' });
  await ctx.post(made.id, { kind: 'question', fits: 'Fits the idea.', question: 'Which palette?', why: 'Simplest.',
    options: [{ id: 'a', label: 'Light', consequence: 'Bright' }, { id: 'b', label: 'Dark', consequence: 'Calm' }], leaning: 'a' });
  // Marks one human line as sent by the assistant, as the hub does for a relayed instruction.
  await page.route((url) => isChatPoll(url, made.id), async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    for (const item of data.items || []) if (item.type === 'human' && !item.card) item.by = 'assistant';
    await fulfillChatJson(route, response, data);
  });
  return { made, plan, mockup, graph };
}

const AGENT_NODE = { name: 'wc-a-worker', role: 'worker', display_title: 'Build the feature', live: true, state: 'working', children: [],
  context: { percent: 40 }, activity: { counts: { files: 10, shell: 5 }, trail: ['files', 'shell', 'web'],
    current: { kind: 'web', label: 'Running tests', since: new Date().toISOString() },
    latest: [{ label: 'Step', at: new Date().toISOString(), state: 'running' }] } };
async function openAgents(page, saved) {
  const machine = terminalMachine();
  const session = { session_instance: 'theme-agent-instance', pane_generation: 1 };
  const lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [AGENT_NODE] };
  await page.route('**/api/agents', (route) => route.fulfill({ json: { leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha',
    project: 'project-a', stage: 'building', counts: { total: 2 }, session: lead, asides: [] }], machines: [] } }));
  await page.route('**/api/sessions/wc-a-worker/{pane,typing}*', async (route) => {
    const url = new URL(route.request().url());
    const operation = url.pathname.split('/').at(-1);
    const result = await machine.terminal({ operation, session, query: url.searchParams,
      input: operation === 'typing' ? route.request().postDataJSON() : undefined });
    await route.fulfill({ status: result.status || 200, json: result.body });
  });
  await open(page, '/app/agents?lead=a&agent=wc-a-worker', saved);
  await expect(page.locator('.activity-trail')).toHaveCount(1);
  return machine;
}

test('a saved light theme with a custom accent applies to every signed-in page', async ({ page }) => {
  const { made, graph } = await seedThread(page);
  const saved = await setTheme(page, { accent: EMERALD });
  const pages = [
    ['/app/thread?id=' + made.id, '#head h1'],
    ['/app/threads', '#list li.row'],
    ['/app/new', '#new-form'],
    [`/app/picture?thread=${made.id}&card=${graph.id}`, 'iframe.picture-frame'],
    [`/app/doc?thread=${made.id}&file=PLAN.md`, '#content h1'],
  ];
  for (const [route, ready] of pages) {
    await open(page, route, saved);
    await expect(page.locator(ready).first()).toBeVisible();
    expect(await cssVar(page, '--accent'), route).toBe(EMERALD);
    await expect(page.locator('body'), route).toHaveCSS('background-color', LIGHT_BG);
    expect(await page.evaluate(() => getComputedStyle(document.body).colorScheme), route).toBe('light');
  }
  await open(page, `/app/picture?thread=${made.id}&card=${graph.id}`, saved);
  const frame = page.frameLocator('iframe.picture-frame');
  await expect(frame.locator('.node').first()).toBeVisible();
  await expect(frame.locator('html')).toHaveAttribute('data-theme-mode', 'light');
  expect(await tokenRgb(frame, '--bg')).toBe(LIGHT_BG);
  await openAgents(page, saved);
  expect(await cssVar(page, '--accent')).toBe(EMERALD);
  await expect(page.locator('body')).toHaveCSS('background-color', LIGHT_BG);
});

test('accent labels, attribution and code blocks stay readable in light mode', async ({ page }) => {
  const { made } = await seedThread(page);
  const saved = await setTheme(page, { accent: EMERALD });
  await open(page, `/app/thread?id=${made.id}`, saved);

  const by = page.locator('.bubble.human .by-assistant').first();
  await expect(by).toBeVisible();
  await expect(by).toHaveCSS('color', await rgbOf(page, await cssVar(page, '--ink-2')));
  expect(await textContrast(by)).toBeGreaterThanOrEqual(4.5);

  const chip = page.locator('.lead-chip', { hasText: 'Juniper' }).first();
  await expect(chip).toHaveCSS('color', await rgbOf(page, await cssVar(page, '--accent-text')));
  expect(await textContrast(chip)).toBeGreaterThanOrEqual(4.5);

  const code = page.locator('#chat .md pre.md-code').first();
  const figure = await rgbOf(page, await cssVar(page, '--figure'));
  await expect(code).toHaveCSS('background-color', figure);
  expect(await textContrast(code.locator('code'))).toBeGreaterThanOrEqual(4.5);

  await openAgents(page, saved);
  const running = page.locator('.latest-running').first();
  await expect(running).toHaveCSS('color', await rgbOf(page, await cssVar(page, '--accent-text')));
  expect(await textContrast(running)).toBeGreaterThanOrEqual(4.5);
});

test('the assistant pop-up attribution and filled hover pairs stay readable', async ({ page }) => {
  await page.evaluate(async () => {
    const r = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) });
    if (!r.ok) throw new Error('preferences ' + r.status);
  });
  const status = await page.evaluate(async () => (await fetch('/wheelchair/api/assistant')).json());
  await ctx.timedTranscript(status.thread, [['human', 'Sent for you', '2026-01-01T10:00:00.000Z'], ['assistant', 'Done', '2026-01-01T10:01:00.000Z']]);
  await page.route((url) => isChatPoll(url, status.thread), async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    for (const item of data.items || []) if (item.type === 'human' && !item.card) item.by = 'assistant';
    await fulfillChatJson(route, response, data);
  });
  await ctx.make({ cli: 'claude' });

  for (const theme of [{ mode: 'light', preset: 'slate', accent: '#ffffff' }, { mode: 'dark', preset: 'slate', accent: '#ffffff' }, { mode: 'dark', accent: null }]) {
    const saved = await setTheme(page, theme);
    await open(page, '/app/threads', saved);
    await page.locator('.wc-asst-float').click();
    const tag = page.locator('.wc-asst-human .wc-asst-tag').first();
    await expect(tag).toBeVisible();
    expect(await textContrast(tag), JSON.stringify(theme)).toBeGreaterThanOrEqual(4.5);
  }

  for (const theme of [{ mode: 'dark', accent: '#ffffff' }, { mode: 'dark', accent: '#000000' }, { mode: 'light', accent: '#ffffff' }, { mode: 'light', accent: EMERALD }]) {
    const saved = await setTheme(page, theme);
    await open(page, '/app/threads', saved);
    const hoverBg = await rgbOf(page, await cssVar(page, '--accent-hover'));
    const hoverInk = await rgbOf(page, await cssVar(page, '--accent-hover-ink'));
    const check = async (locator, name) => {
      await locator.hover();
      const label = `${name} ${JSON.stringify(theme)}`;
      await expect(locator, label).toHaveCSS('background-color', hoverBg);
      await expect(locator, label).toHaveCSS('color', hoverInk);
      expect(await textContrast(locator), label).toBeGreaterThanOrEqual(4.5);
    };
    await page.evaluate(() => {
      const button = document.createElement('button');
      button.className = 'primary'; button.id = 'probe-primary'; button.textContent = 'Primary';
      document.querySelector('.col-main').prepend(button);
      document.querySelector('.shell').classList.remove('on-index');
    });
    await check(page.locator('#probe-primary'), 'primary button');
    await check(page.locator('#new-toggle'), 'new thread');
    await check(page.locator('.wc-asst-float'), 'floating button');
    await page.locator('.wc-asst-float').click();
    await page.getByRole('textbox', { name: 'Message the assistant' }).fill('hello');
    await expect(page.locator('.wc-asst-send')).toBeEnabled();
    await check(page.locator('.wc-asst-send'), 'pop-up send');
  }
});

test('keyboard focus rings on the composer, answer box and mockup comment box stay visible', async ({ page }) => {
  const { made } = await seedThread(page);
  for (const accent of ['#8a8a8a', '#ffffff']) {
    const saved = await setTheme(page, { accent });
    await open(page, `/app/thread?id=${made.id}`, saved);
    await page.getByRole('button', { name: 'Comment on a spot' }).click();
    await page.locator('.spot-layer').evaluate((n) => n.scrollIntoView({ block: 'center' }));
    await page.locator('.spot-layer').click({ position: { x: 40, y: 40 } });
    const vis = await rgbOf(page, await cssVar(page, '--accent-vis'));
    for (const [focusSelector, ringSelector] of [
      ['#composer textarea', '#composer .composer-box'],
      ['.own-words textarea', '.own-words textarea'],
      ['.spot-box .spot-text', '.spot-box .spot-text'],
    ]) {
      const input = page.locator(focusSelector).first();
      const ring = page.locator(ringSelector).first();
      await input.focus();
      const label = `${ringSelector} ${accent}`;
      await expect(ring, label).toHaveCSS('outline-style', 'solid');
      await expect(ring, label).toHaveCSS('outline-width', '2px');
      await expect(ring, label).toHaveCSS('outline-color', vis);
      expect(await ring.evaluate((n) => {
        const { parse, ratio, behind } = window.__color;
        return ratio(parse(getComputedStyle(n).outlineColor), behind(n.parentElement));
      }), label).toBeGreaterThanOrEqual(3);
      if (focusSelector !== ringSelector) {
        await expect(input, `${focusSelector} no inner ring ${accent}`).toHaveCSS('outline-style', 'none');
        const [inRect, ringRect] = await Promise.all([input.boundingBox(), ring.boundingBox()]);
        expect(inRect.x - ringRect.x, `${focusSelector} left inset`).toBeGreaterThanOrEqual(10);
        expect(inRect.y - ringRect.y, `${focusSelector} top inset`).toBeGreaterThanOrEqual(10);
      }
    }
    // The comment box sits on the figure surface, the hardest one for a mid grey.
    await expect(page.locator('.card-diagram .spot-box')).toHaveCSS('background-color', await rgbOf(page, await cssVar(page, '--figure')));
  }
});

test('the working dot, activity outline and trail stay visible with white and black accents', async ({ page }) => {
  const { made } = await seedThread(page);
  for (const accent of ['#ffffff', '#000000', '#696969']) {
    const saved = await setTheme(page, { accent });
    await open(page, '/app/threads', saved);
    const dot = page.locator(`#list li[data-id="${made.id}"] .dotmark.working:not(.amber):not(.green)`);
    // The seeded question card turns the dot amber; the plain working dot is what the accent colours.
    await page.locator(`#list li[data-id="${made.id}"] .dotmark`).first().evaluate((n) => { n.className = 'dotmark working'; });
    await expect(dot).toHaveCount(1);
    expect(await dot.evaluate((n) => {
      const { parse, ratio, behind } = window.__color;
      return ratio(parse(getComputedStyle(n).backgroundColor), behind(n.parentElement));
    }), `dot ${accent}`).toBeGreaterThanOrEqual(3);

    await openAgents(page, saved);
    const panel = await cssVar(page, '--panel-3');
    for (const surface of ['--panel-3', '--accent-soft']) {
      const under = await cssVar(page, surface);
      await expect.poll(() => page.locator('.agents-entry.selected').evaluate((n, color) => {
        if (!n.isConnected) return null;
        const { parse, ratio } = window.__color;
        return ratio(parse(getComputedStyle(n).borderTopColor), parse(color));
      }, under), `selected entry border on ${surface} ${accent}`).toBeGreaterThanOrEqual(3);
    }
    const outline = await page.locator('.activity-spot.current').evaluate((n, under) => {
      const { parse, ratio } = window.__color;
      const style = getComputedStyle(n);
      return { stroke: ratio(parse(style.stroke), parse(under)), fill: ratio(parse(style.stroke), parse(style.fill)) };
    }, panel);
    expect(outline.stroke, `outline ${accent}`).toBeGreaterThanOrEqual(3);
    expect(outline.fill, `outline on its fill ${accent}`).toBeGreaterThanOrEqual(3);
    const trail = await page.locator('.activity-trail').evaluate((n, under) => {
      const { parse, over, ratio } = window.__color;
      const style = getComputedStyle(n);
      const stroke = parse(style.stroke); stroke[3] = Number(style.strokeOpacity);
      return ratio(over(stroke, parse(under)), parse(under));
    }, panel);
    expect(trail, `trail ${accent}`).toBeGreaterThanOrEqual(3);
  }
});

test('the timeline connector stays visible with a white accent in light mode', async ({ page }) => {
  const { made, plan } = await seedThread(page);
  await fs.writeFile(path.join(plan, 'graphs/steps.json'), JSON.stringify({ form: 'timeline', explanation: 'Two steps.',
    events: [{ when: 'Today', label: 'Start' }, { when: 'Next', label: 'Finish' }] }));
  await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'steps', title: 'Steps', format: 'form' });
  const saved = await setTheme(page, { accent: '#ffffff' });
  await open(page, `/app/thread?id=${made.id}`, saved);
  const event = page.locator('.form-event').first();
  await expect(event).toBeVisible();
  await expect(event).toHaveCSS('border-left-style', 'solid');
  // Both --panel and the surface really behind the line (the diagram card's own).
  const [panelRatio, cardRatio] = await event.evaluate((n, panel) => {
    const { parse, over, ratio, behind } = window.__color;
    return [parse(panel), behind(n)].map((under) => ratio(over(parse(getComputedStyle(n).borderLeftColor), under), under));
  }, await cssVar(page, '--panel'));
  expect(panelRatio, 'against --panel').toBeGreaterThanOrEqual(3);
  expect(cardRatio, 'against the card surface').toBeGreaterThanOrEqual(3);
});

test('a hovered recommended answer keeps a visible border with a white accent in light mode', async ({ page }) => {
  const { made } = await seedThread(page);
  const saved = await setTheme(page, { accent: '#ffffff' });
  await open(page, `/app/thread?id=${made.id}`, saved);
  const option = page.locator('.opt.lean').first();
  await expect(option).toBeEnabled();
  const surfaces = [await cssVar(page, '--panel'), await cssVar(page, '--accent-soft')];
  // Hover and read in one poll: a re-render can replace the button and drop the hover.
  await expect.poll(async () => {
    await option.hover();
    return option.evaluate((n, [panel, soft]) => {
      if (!n.isConnected || !n.matches(':hover')) return null;
      const { parse, over, ratio } = window.__color;
      const base = parse(panel);
      const border = parse(getComputedStyle(n).borderTopColor);
      return Math.min(...[base, over(parse(soft), base)].map((under) => ratio(over(border, under), under)));
    }, surfaces);
  }).toBeGreaterThanOrEqual(3);
});

test('the spinner takes the visible accent', async ({ page }) => {
  const { made } = await seedThread(page);
  const saved = await setTheme(page, { accent: '#ffffff' });
  await open(page, `/app/thread?id=${made.id}`, saved);
  const vis = await cssVar(page, '--accent-vis');
  expect(vis).not.toBe('#ffffff');
  const encoded = '%23' + vis.slice(1);
  expect(await cssVar(page, '--spinner-svg')).toContain(encoded);
  const spinner = page.locator('#working .spinner');
  await expect(spinner).toBeVisible();
  expect(await spinner.evaluate((n) => getComputedStyle(n).backgroundImage)).toContain(encoded);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reduced = await spinner.evaluate((n) => getComputedStyle(n).backgroundImage);
  expect(reduced).toContain(encoded);
  expect(reduced).toContain('spin 4s');
});

test('the standalone document page takes the theme, its links and error banner included', async ({ page }) => {
  const { made, plan } = await seedThread(page);
  // Reading the chat registers the plan with the isolated server.
  expect((await page.request.get(`${ctx.server.url}/api/threads/${made.id}/chat?token=${ctx.server.token}`)).ok()).toBeTruthy();
  const saved = await setTheme(page, { accent: EMERALD });
  const url = `/docs?plan=${encodeURIComponent(plan)}`;
  await open(page, `${url}&file=PLAN.md`, saved);
  await expect(page.locator('body')).toHaveCSS('background-color', LIGHT_BG);
  expect(await page.evaluate(() => getComputedStyle(document.body).colorScheme)).toBe('light');
  const link = page.locator('#content a');
  await expect(link).toHaveCSS('color', await rgbOf(page, await cssVar(page, '--accent-text')));
  expect(await textContrast(link)).toBeGreaterThanOrEqual(4.5);
  await link.hover();
  await expect(link).toHaveCSS('color', await rgbOf(page, await cssVar(page, '--accent-hi')));

  await page.route('**/wheelchair/doc?*', (route) => route.fulfill({ status: 500, body: 'broken' }));
  await open(page, `${url}&file=IDEA.md`, saved);
  const banner = page.locator('#error-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toHaveCSS('background-color', await rgbOf(page, await cssVar(page, '--bad-bg')));
  await expect(banner).toHaveCSS('border-top-color', await rgbOf(page, await cssVar(page, '--bad')));
  await expect(banner).toHaveCSS('color', await rgbOf(page, await cssVar(page, '--bad-text')));
  expect(await textContrast(banner)).toBeGreaterThanOrEqual(4.5);
});

test('the terminal stays dark with a readable typing cursor in light mode', async ({ page }) => {
  await page.addInitScript(() => {
    // Keeps a handle on the xterm instances so the theme they were given can be read back.
    let Real;
    window.__terms = [];
    Object.defineProperty(window, 'Terminal', { configurable: true,
      get: () => Real && class extends Real { constructor(options) { super(options); window.__terms.push(this); } },
      set: (value) => { Real = value; } });
  });
  const saved = await setTheme(page, { accent: EMERALD });
  const machine = await openAgents(page, saved);
  await page.getByRole('button', { name: 'Open terminal' }).click();
  const host = page.locator('#agents-terminal .tv-host');
  await expect(host).toHaveCSS('background-color', DARK_TERM);
  await expect(host).toHaveCSS('color', 'rgb(230, 232, 236)');
  expect(await host.evaluate((n) => getComputedStyle(n).colorScheme)).toBe('dark');
  await expect(host.locator('.xterm-viewport')).toHaveCSS('background-color', DARK_TERM);
  await page.getByRole('button', { name: 'View only' }).click();
  await expect(page.getByRole('button', { name: 'Typing' })).toBeVisible();
  expect(await cssVar(page, '--warn')).not.toBe('#d9a441');
  expect(await page.evaluate(() => window.__terms.at(-1).options.theme)).toEqual({ background: '#0c0e10', foreground: '#e6e8ec', cursor: '#d9a441' });
  await page.getByRole('button', { name: 'Typing' }).click();
  await expect.poll(() => machine.owner).toBeNull();
  expect(machine.calls.map((call) => call.op)).toEqual(['acquire', 'release']);
  await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__terms.at(-1).options.theme.cursor)).toBe('#e6e8ec');
});

// signin.html carries no stylesheet, so its default is the browser's own; the theme must not reach it.
test('sign-in keeps its default look', async ({ page, browser }) => {
  await setTheme(page, { accent: EMERALD });
  const context = await browser.newContext();
  try {
    const stranger = await context.newPage();
    await stranger.addInitScript(() => localStorage.setItem('wc-theme-v1', JSON.stringify({ mode: 'light', preset: 'default', accent: '#10b981', revision: 99 })));
    const response = await stranger.goto(`${ctx.server.url}/app/threads`);
    expect(response.status()).toBe(401);
    expect(await stranger.evaluate(() => ({ mode: document.documentElement.dataset.themeMode || null,
      style: document.documentElement.getAttribute('style'), scripts: document.scripts.length,
      body: getComputedStyle(document.body).backgroundColor, controller: !!window.wcTheme })))
      .toEqual({ mode: null, style: null, scripts: 0, body: 'rgba(0, 0, 0, 0)', controller: false });
  } finally {
    await context.close();
  }
});

test('a reload in light mode is light before the body exists', async ({ page }) => {
  const saved = await setTheme(page, { accent: EMERALD });
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      observer.disconnect();
      window.__firstPaint = { mode: document.documentElement.dataset.themeMode || null, bg: document.documentElement.style.getPropertyValue('--bg') };
    }).observe(document, { childList: true, subtree: true });
  });
  await open(page, '/app/threads', saved);
  // With the hub silent, only the cached pre-paint script can colour the page.
  await page.route('**/api/settings/theme', () => {});
  for (const route of ['/app/threads', '/app/new', '/app/agents', '/app/projects', '/app/terminal?name=x',
    '/app/thread?id=x', '/app/doc?thread=x&file=PLAN.md', '/app/file?thread=x&file=y', '/app/picture?thread=x&card=y']) {
    await page.goto(`${ctx.server.url}${route}`, { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => window.__firstPaint), route).toEqual({ mode: 'light', bg: '#f6f7f9' });
  }
});

test('with a background picture in light mode the content surfaces stay opaque', async ({ page }) => {
  const { made } = await seedThread(page);
  const saved = await setTheme(page, { accent: EMERALD });
  await page.goto(`${ctx.server.url}/app/settings#you`);
  await expect.poll(() => page.evaluate(() => window.wcBackground.current().metadata !== null)).toBe(true);
  await page.getByLabel('Choose background image').setInputFiles(path.join(__dirname, 'fixtures/background-browser/quadrants.png'));
  const editor = page.locator('.background-editor');
  await expect(page.locator('.background-layer img')).toHaveCount(1);
  await editor.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(editor.getByRole('status').filter({ hasText: 'Saved' })).toBeVisible();
  await open(page, `/app/thread?id=${made.id}`, saved);
  await expect(page.locator('.background-layer img')).toHaveCount(1);
  const bg = await rgbOf(page, await cssVar(page, '--bg'));
  expect(bg).toBe(LIGHT_BG);
  for (const selector of ['.thread-head', '.bubble.assistant', '#composer', '.col-list', '.col-side']) {
    await expect(page.locator(selector).first(), selector).toHaveCSS('background-color', bg);
  }
  const panel = await rgbOf(page, await cssVar(page, '--panel'));
  await expect(page.locator('.card-question').first()).toHaveCSS('background-color', panel);
});

// ---- graph viewer (docs/plans/graph-viewer-theme, Spec §4.2) ----

const node = (id, x, y, extra = {}) => ({ id, label: id, kind: 'step', exclusive: false, ref: null, note: null, graph: null, x, y, ...extra });
const edge = (from, to, extra = {}) => ({ id: `${from}->${to}`, from, to, label: '', kind: 'data', value: null, inferred: false, note: null, ...extra });
const graphOf = (nodes, edges, extra = {}) => ({ schema: 1, title: 'Themed', source: 'code-read', source_detail: 'test',
  explanation: null, groups: [], nodes, edges, ...extra });
// `mid` is boxed in above and below, so its detail panel overlaps and carries a leader; `mid` and `side`
// are too close for their label, which therefore sits off its line with an edge leader.
const THEMED = graphOf(
  [node('top', 0, 0, { graph: 'child' }),
    node('mid', 0, 88, { exclusive: true, graph: 'gone', ref: 'a.md:1', note: 'A note.' }),
    node('low', 0, 176), node('side', 214, 88)],
  [edge('top', 'mid', { label: 'hands on' }), edge('mid', 'low', { label: 'next', kind: 'sequence' }),
    edge('mid', 'side', { label: 'a long label that cannot fit between them', value: 'v', inferred: true })]);
const runNode = (id, x, status, needs = null) => node(id, x, 0, { task: `T-${id}`, status, needs });
const RUN = graphOf([runNode('finished', 0, 'done'), runNode('blocked', 320, 'needs-you', 'Choose the audience')], [], { run: true });
const DEFAULT_DARK = { mode: 'dark', preset: 'default', accent: null };

async function seedGraph(graph) {
  const made = await ctx.make({ cli: 'claude' });
  const worktree = path.join(ctx.state, 'worktree');
  const dir = path.join(worktree, 'docs/plans/dark/graphs');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, 'themed.json'), JSON.stringify(graph));
  await fs.writeFile(path.join(dir, 'child.json'), JSON.stringify(graphOf([node('inside', 0, 0)], [])));
  await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
  const card = await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'themed', title: 'Themed', format: 'graph' });
  return { route: `/app/picture?thread=${made.id}&card=${card.id}`, file: path.join(dir, 'themed.json') };
}
async function graphFrame(page, saved) {
  const frame = page.frameLocator('iframe.picture-frame');
  await expect(frame.locator('.node').first()).toBeVisible();
  await expect(frame.locator('html')).toHaveAttribute('data-theme-mode', saved.mode);
  return frame;
}
async function openGraph(page, graph, theme) {
  const saved = await setTheme(page, theme);
  const seeded = await seedGraph(graph);
  await open(page, seeded.route, saved);
  return { saved, ...seeded, frame: await graphFrame(page, saved) };
}

// `scope` is a page or a frame locator; the colour comes back as the browser's rgb() form.
const token = (scope, name) => scope.locator('html').evaluate((n, v) => getComputedStyle(n).getPropertyValue(v).trim(), name);
const tokenRgb = async (scope, name) => scope.locator('html').evaluate((n, v) => {
  const value = getComputedStyle(n).getPropertyValue(v).trim();
  if (!value) return `${v} is not set`;
  const [r, g, b] = window.__color.parse(value);
  return `rgb(${r}, ${g}, ${b})`;
}, name);
// Contrast between two computed colours, each read as [selector, property] or a custom property name.
const ratioIn = (scope, first, second) => scope.locator('html').evaluate((html, [a, b]) => {
  const read = (spec) => window.__color.parse(Array.isArray(spec)
    ? getComputedStyle(document.querySelector(spec[0])).getPropertyValue(spec[1])
    : getComputedStyle(html).getPropertyValue(spec).trim());
  return window.__color.ratio(read(a), read(b));
}, [first, second]);

const nodeBox = (frame, id) => frame.locator(`g.node[data-id="${id}"] rect.node-box`);
const edgePart = (frame, id, part) => frame.locator(`g.edge[data-id="${id}"] ${part}`);
async function clickAt(page, locator, dy) {
  const box = await locator.boundingBox();
  await page.mouse.click(box.x + box.width / 2, box.y + (dy ?? box.height / 2));
  await page.mouse.move(0, 0);
}
// Near the top of the box, clear of its child badge.
async function selectNode(page, frame, id) {
  await clickAt(page, nodeBox(frame, id), 12);
  await expect(frame.locator(`g.node[data-id="${id}"]`)).toHaveClass(/\bselected\b/);
}
async function selectEdge(page, frame, id) {
  await clickAt(page, frame.locator(`rect.edge-label-bg[data-id="${id}"]`));
  await expect(frame.locator(`g.edge[data-id="${id}"]`)).toHaveClass(/\bselected\b/);
}
// The topbar's Select button only shows on touch; its colours are what is under test here.
async function activeSelect(page, frame) {
  const button = frame.locator('#select-toggle');
  await button.evaluate((n) => { n.hidden = false; });
  await button.click();
  await expect(button).toHaveClass(/\bactive\b/);
  await page.mouse.move(0, 0);
  return button;
}

// Downloads the PNG and counts the pixels of each rgb() colour asked for; `corner` is the canvas background.
async function exportPixels(page, colours) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator('#download').click()]);
  const bytes = await fs.readFile(await download.path());
  // The page's CSP blocks fetching a data: URL, so the PNG is decoded from bytes.
  return page.evaluate(async ({ b64, colours }) => {
    const raw = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([raw], { type: 'image/png' }));
    const canvas = document.createElement('canvas'); canvas.width = bitmap.width; canvas.height = bitmap.height;
    const g = canvas.getContext('2d'); g.drawImage(bitmap, 0, 0);
    const data = g.getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = colours.map(() => 0);
    for (let p = 0; p < data.length; p += 4) {
      const at = colours.indexOf(`rgb(${data[p]}, ${data[p + 1]}, ${data[p + 2]})`);
      if (at !== -1) counts[at]++;
    }
    return { corner: `rgb(${data[0]}, ${data[1]}, ${data[2]})`, counts };
  }, { b64: bytes.toString('base64'), colours });
}
// A node box is 200x74 and drawn at 2x, so one box alone leaves far more flat pixels than this.
const BOX_PIXELS = 5000;

test('a graph on a light Picture page renders and exports in the saved light theme', async ({ page }) => {
  const { frame } = await openGraph(page, THEMED, { accent: EMERALD });
  await expect(page.locator('body')).toHaveCSS('background-color', LIGHT_BG);
  await expect(frame.locator('html')).toHaveAttribute('data-theme-mode', 'light');
  await expect(frame.locator('svg#canvas')).toHaveCSS('background-color', LIGHT_BG);
  const panel = await tokenRgb(frame, '--panel');
  await expect(nodeBox(frame, 'low')).toHaveCSS('fill', panel);
  const vis = await tokenRgb(frame, '--accent-vis');
  const leader = frame.locator('line.edge-leader[data-id="mid->side"]');
  await expect(leader).toHaveCSS('stroke', await tokenRgb(frame, '--graph-stroke'));
  await expect(leader).toHaveCSS('opacity', '1');

  // A node alone: selecting a node and an edge together would suppress the detail panel.
  await selectNode(page, frame, 'mid');
  await expect(nodeBox(frame, 'mid')).toHaveCSS('stroke', vis);
  await expect(frame.locator('.detail.overlapping')).toHaveCount(1);
  await expect(frame.locator('.detail-leader')).toHaveCSS('stroke', vis);
  await expect(frame.locator('.detail-leader')).toHaveCSS('opacity', '1');

  await selectEdge(page, frame, 'mid->side');
  await expect(edgePart(frame, 'mid->side', '.edge-line')).toHaveCSS('stroke', vis);
  for (const end of ['from', 'to']) {
    const handle = edgePart(frame, 'mid->side', `.edge-handle[data-end="${end}"]`);
    await expect(handle).toHaveCSS('fill', vis);
    await expect(handle).toHaveCSS('opacity', '1');
  }
  await expect(leader).toHaveCSS('stroke', await tokenRgb(frame, '--graph-stroke'));
  await expect(leader).toHaveCSS('opacity', '1');

  await frame.locator('#clear-selection').click();
  await expect(frame.locator('.selected')).toHaveCount(0);
  const png = await exportPixels(page, [LIGHT_BG, panel]);
  expect(png.corner).toBe(LIGHT_BG);
  expect(png.counts[0], 'background pixels').toBeGreaterThan(BOX_PIXELS);
  expect(png.counts[1], 'light node pixels').toBeGreaterThan(BOX_PIXELS);
});

test('run statuses keep their text colour, status stroke and a distinct selected fill in light mode', async ({ page }) => {
  const { frame } = await openGraph(page, RUN, { accent: '#ffffff' });
  const badText = await tokenRgb(frame, '--bad-text');
  await expect(frame.locator('.status-tag.status-needs-you')).toHaveCSS('fill', badText);
  await expect(frame.locator('.needs-text').first()).toHaveCSS('fill', badText);
  const vis = await tokenRgb(frame, '--accent-vis');
  const plain = await tokenRgb(frame, '--graph-node-bg');
  const chosen = await tokenRgb(frame, '--graph-node-selected-bg');
  expect(chosen).not.toBe(plain);
  for (const [id, stroke] of [['finished', '--good'], ['blocked', '--bad']]) {
    const status = await tokenRgb(frame, stroke);
    expect(status, id).not.toBe(vis);
    await expect(nodeBox(frame, id), id).toHaveCSS('fill', plain);
    await expect(nodeBox(frame, id), id).toHaveCSS('stroke', status);
    await selectNode(page, frame, id);
    await expect(nodeBox(frame, id), id).toHaveCSS('fill', chosen);
    await expect(nodeBox(frame, id), id).toHaveCSS('stroke', status);
    if (id === 'blocked') {
      await expect(frame.locator('.status-tag.status-needs-you')).toHaveCSS('fill', badText);
      await expect(frame.locator('g.node[data-id="blocked"] .needs-text').first()).toHaveCSS('fill', badText);
    }
    await frame.locator('#clear-selection').click();
  }
});

test('the PNG background comes from the graph frame when its theme differs from the Picture page', async ({ page }) => {
  const { frame } = await openGraph(page, THEMED, {});
  // The frame's own theme controller holds Default Dark; its polling cannot repaint over a preview.
  await frame.locator('html').evaluate((_, theme) => {
    window.wcTheme.preview(window.wcTheme.acquire(), theme);
  }, DEFAULT_DARK);
  await expect(frame.locator('html')).toHaveAttribute('data-theme-mode', 'dark');
  await expect(frame.locator('svg#canvas')).toHaveCSS('background-color', 'rgb(20, 22, 26)');
  await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'light');
  await expect(page.locator('body')).toHaveCSS('background-color', LIGHT_BG);
  const png = await exportPixels(page, ['rgb(33, 37, 44)', LIGHT_BG]);
  expect(png.corner).toBe('rgb(20, 22, 26)');
  expect(png.counts[0], 'dark node pixels').toBeGreaterThan(BOX_PIXELS);
  expect(png.counts[1], 'parent page background pixels').toBe(0);
});

test('Default Dark graphs keep their exact colours and opacities', async ({ page }) => {
  const { frame } = await openGraph(page, THEMED, DEFAULT_DARK);
  const accent = 'rgb(91, 157, 217)';
  const amber = 'rgb(216, 180, 95)';
  await expect(nodeBox(frame, 'low')).toHaveCSS('fill', 'rgb(33, 37, 44)');
  await expect(frame.locator('g.node[data-id="top"] .open-child-bg')).toHaveCSS('fill', 'rgb(44, 51, 64)');
  await expect(frame.locator('g.node[data-id="mid"] .open-child.disabled .open-child-bg')).toHaveCSS('fill', 'rgb(44, 51, 64)');
  await expect(frame.locator('.node-fork')).toHaveCSS('fill', amber);
  await expect(edgePart(frame, 'mid->low', '.edge-line')).toHaveCSS('opacity', '0.85');
  await expect(frame.locator('line.edge-leader[data-id="mid->side"]')).toHaveCSS('opacity', '0.6');

  await selectNode(page, frame, 'mid');
  await expect(nodeBox(frame, 'mid')).toHaveCSS('fill', 'rgb(43, 49, 64)');
  await expect(frame.locator('.detail-leader')).toHaveCSS('opacity', '0.8');

  await selectEdge(page, frame, 'mid->side');
  await expect(edgePart(frame, 'mid->side', '.edge-handle[data-end="to"]')).toHaveCSS('opacity', '0.9');
  await expect(frame.locator('.detail-inferred').first()).toHaveCSS('fill', amber);

  const select = await activeSelect(page, frame);
  await expect(select).toHaveCSS('background-color', accent);
  await expect(select).toHaveCSS('color', 'rgb(20, 22, 26)');
  await expect(select).toHaveCSS('border-top-color', accent);
  await select.hover();
  await expect(select).toHaveCSS('background-color', 'rgb(43, 53, 66)');
  await expect(select).toHaveCSS('color', 'rgb(20, 22, 26)');
  await expect(select).toHaveCSS('border-top-color', accent);
});

test('Default Dark needs-you text uses the readable bad-text colour', async ({ page }) => {
  const { frame } = await openGraph(page, RUN, DEFAULT_DARK);
  await expect(frame.locator('.status-tag.status-needs-you')).toHaveCSS('fill', 'rgb(224, 154, 150)');
  await expect(frame.locator('.needs-text').first()).toHaveCSS('fill', 'rgb(224, 154, 150)');
});

for (const accent of ['#ffffff', '#000000']) {
  test(`Default Light graph states stay visible with a ${accent} accent`, async ({ page }) => {
    const { frame } = await openGraph(page, THEMED, { accent });
    const vis = await tokenRgb(frame, '--accent-vis');
    const leader = frame.locator('line.edge-leader[data-id="mid->side"]');
    await expect(leader).toHaveCSS('opacity', '1');
    await expect(leader).toHaveCSS('stroke', await tokenRgb(frame, '--graph-stroke'));

    const disabled = 'g.node[data-id="mid"] .open-child.disabled';
    await expect(frame.locator(`${disabled} .open-child-bg`)).toHaveCSS('fill', await tokenRgb(frame, '--graph-child-disabled-bg'));
    await expect(frame.locator(`${disabled} .open-child-label`)).toHaveCSS('fill', await tokenRgb(frame, '--dim'));
    expect(await ratioIn(frame, [`${disabled} .open-child-label`, 'fill'], [`${disabled} .open-child-bg`, 'fill'])).toBeGreaterThanOrEqual(4.5);

    await selectNode(page, frame, 'mid');
    const chosen = await tokenRgb(frame, '--graph-node-selected-bg');
    expect(chosen).not.toBe(await tokenRgb(frame, '--graph-node-bg'));
    await expect(nodeBox(frame, 'mid')).toHaveCSS('fill', chosen);
    await expect(nodeBox(frame, 'low')).toHaveCSS('fill', await tokenRgb(frame, '--graph-node-bg'));
    await expect(nodeBox(frame, 'mid')).toHaveCSS('stroke', vis);
    expect(await ratioIn(frame, ['g.node.selected .node-box', 'stroke'], '--bg')).toBeGreaterThanOrEqual(3);
    await expect(frame.locator('.detail-leader')).toHaveCSS('stroke', vis);
    await expect(frame.locator('.detail-leader')).toHaveCSS('opacity', '1');

    await selectEdge(page, frame, 'mid->side');
    await expect(edgePart(frame, 'mid->side', '.edge-line')).toHaveCSS('stroke', vis);
    const handle = edgePart(frame, 'mid->side', '.edge-handle[data-end="to"]');
    await expect(handle).toHaveCSS('fill', vis);
    await expect(handle).toHaveCSS('opacity', '1');

    const select = await activeSelect(page, frame);
    for (const state of ['resting', 'hover']) {
      if (state === 'hover') await select.hover();
      const background = state === 'hover' ? '--graph-select-active-hover-bg' : '--accent';
      await expect(select, state).toHaveCSS('background-color', await tokenRgb(frame, background));
      await expect(select, state).toHaveCSS('border-top-color', vis);
      expect(await ratioIn(frame, ['#select-toggle', 'border-top-color'], '--panel'), state).toBeGreaterThanOrEqual(3);
      expect(await ratioIn(frame, ['#select-toggle', 'color'], ['#select-toggle', 'background-color']), state).toBeGreaterThanOrEqual(4.5);
    }
  });
}

// The standalone address needs the remembered session from signIn and a registered graph, which
// opening its Picture page does.
async function standalone(page, graph, theme) {
  const opened = await openGraph(page, graph, theme);
  const url = `${ctx.server.url}/?path=${encodeURIComponent(opened.file)}`;
  await page.goto(url);
  await expect(page.locator('.node').first()).toBeVisible();
  return { ...opened, url };
}

test('a standalone graph reload in light mode is light before the body exists', async ({ page }) => {
  const { saved, url } = await standalone(page, THEMED, { accent: EMERALD });
  await themed(page, saved);
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      observer.disconnect();
      window.__firstPaint = { mode: document.documentElement.dataset.themeMode || null, bg: document.documentElement.style.getPropertyValue('--bg') };
    }).observe(document, { childList: true, subtree: true });
  });
  // With the hub silent, only the cached pre-paint script can colour the page.
  await page.route('**/api/settings/theme', () => {});
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  expect(await page.evaluate(() => window.__firstPaint)).toEqual({ mode: 'light', bg: '#f6f7f9' });
  await expect(page.locator('svg#canvas')).toHaveCSS('background-color', LIGHT_BG);
});

test('a standalone graph with no cached theme and no hub answer uses the Default Dark fallbacks', async ({ page }) => {
  const { url } = await standalone(page, THEMED, { accent: EMERALD });
  await page.addInitScript(() => localStorage.clear());
  await page.route('**/api/settings/theme', () => {});
  await page.goto(url);
  await expect(page.locator('.node').first()).toBeVisible();
  expect(await page.locator('html').getAttribute('data-theme-mode')).toBeNull();
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 22, 26)');
  await expect(nodeBox(page, 'low')).toHaveCSS('fill', 'rgb(33, 37, 44)');
  const tokens = await page.evaluate(() => {
    const css = document.querySelector('style').textContent;
    const referenced = [...new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]))];
    const expected = window.wcThemePalette.resolveTheme({ mode: 'dark', preset: 'default', accent: null }, false).vars;
    const computed = getComputedStyle(document.documentElement);
    return { count: referenced.length,
      wrong: referenced.map((name) => [name, computed.getPropertyValue(name).trim(), expected[name]]).filter(([, got, want]) => got !== want) };
  });
  expect(tokens.count).toBeGreaterThan(30);
  expect(tokens.wrong).toEqual([]);
});

test('saving a theme in Settings updates an open Picture graph and its next PNG without a reload', async ({ page }) => {
  test.setTimeout(60000);
  const { frame } = await openGraph(page, THEMED, {});
  const first = await exportPixels(page, []);
  expect(first.corner).toBe(LIGHT_BG);
  await page.evaluate(() => { window.__notReloaded = true; });
  await frame.locator('html').evaluate(() => { window.__notReloaded = true; });

  const settings = await page.context().newPage();
  await settings.addInitScript(installColorHelpers);
  await settings.goto(`${ctx.server.url}/app/settings#you`);
  const editor = settings.locator('.theme-editor');
  await expect(editor.getByRole('button', { name: 'Dark', exact: true })).toBeEnabled();
  await editor.getByRole('button', { name: 'Dark', exact: true }).click();
  await editor.getByRole('button', { name: 'Forest', exact: true }).click();
  await editor.getByRole('button', { name: 'Save theme', exact: true }).click();
  await expect(editor.getByRole('status')).toHaveText('Saved');
  const bg = await tokenRgb(settings, '--bg');
  const nodeBg = await tokenRgb(settings, '--graph-node-bg');
  expect(bg).not.toBe(LIGHT_BG);
  await settings.close();

  await page.bringToFront();
  await expect(frame.locator('html')).toHaveAttribute('data-theme-preset', 'forest', { timeout: 25000 });
  await expect(frame.locator('svg#canvas')).toHaveCSS('background-color', bg);
  await expect(nodeBox(frame, 'low')).toHaveCSS('fill', nodeBg);
  const png = await exportPixels(page, [nodeBg]);
  expect(png.corner).toBe(bg);
  expect(png.counts[0], 'new node pixels').toBeGreaterThan(BOX_PIXELS);
  expect(await page.evaluate(() => window.__notReloaded)).toBe(true);
  expect(await frame.locator('html').evaluate(() => window.__notReloaded)).toBe(true);
});

const CUSTOM_THEME = { id: 'custom-render', name: 'Render',
  dark: { bg: '#101820', panel: '#202830', ink: '#eeeeee', line: '#46505a', accent: '#aabbcc' },
  light: { bg: '#f1f2f3', panel: '#e4e5e6', ink: '#111111', line: '#a0a0a0', accent: '#123456' } };

test('cached custom theme paints before body on app, standalone doc and graph', async ({ page }) => {
  const { url } = await standalone(page, THEMED, {});
  const { made, plan } = await seedThread(page);
  expect((await page.request.get(`${ctx.server.url}/api/threads/${made.id}/chat?token=${ctx.server.token}`)).ok()).toBeTruthy();
  const docUrl = `${ctx.server.url}/docs?plan=${encodeURIComponent(plan)}&file=PLAN.md`;
  const saved = await setTheme(page, { mode: 'dark', preset: CUSTOM_THEME.id, custom: [CUSTOM_THEME] });
  await page.addInitScript((theme) => {
    localStorage.setItem('wc-theme-v1', JSON.stringify(theme));
    new MutationObserver((_, observer) => {
      if (!document.body) return;
      observer.disconnect();
      window.__customFirstPaint = { mode: document.documentElement.dataset.themeMode, bg: document.documentElement.style.getPropertyValue('--bg') };
    }).observe(document, { childList: true, subtree: true });
  }, saved);
  await page.route('**/api/settings/theme', () => {});
  for (const target of [`${ctx.server.url}/app/threads`, docUrl, url]) {
    await page.goto(target, { waitUntil: 'domcontentloaded' });
    expect(await page.evaluate(() => window.__customFirstPaint), target).toEqual({ mode: 'dark', bg: CUSTOM_THEME.dark.bg });
  }
});

test('system custom theme follows OS and syncs to another open tab', async ({ page, context }) => {
  test.setTimeout(60000);
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto(`${ctx.server.url}/app/threads`);
  const other = await context.newPage();
  await other.emulateMedia({ colorScheme: 'dark' });
  await other.goto(`${ctx.server.url}/app/threads`);
  await expect.poll(() => other.evaluate(() => window.wcTheme?.current().metadata?.revision)).toBe(0);
  const saved = await setTheme(page, { mode: 'system', preset: CUSTOM_THEME.id, custom: [CUSTOM_THEME] });
  await page.evaluate(() => window.wcTheme.refresh());
  await expect.poll(() => cssVar(page, '--bg')).toBe(CUSTOM_THEME.dark.bg);
  await expect.poll(() => cssVar(other, '--bg'), { timeout: 25000 }).toBe(CUSTOM_THEME.dark.bg);
  expect(await other.evaluate(() => window.wcTheme.current().metadata.revision)).toBe(saved.revision);
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => cssVar(page, '--bg')).toBe(CUSTOM_THEME.light.bg);
  await expect.poll(() => cssVar(page, '--accent')).toBe(CUSTOM_THEME.light.accent);
  await other.close();
});
