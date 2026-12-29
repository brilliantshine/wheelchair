'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { expect } = require('@playwright/test');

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


module.exports = { popupFixture, openOneScreen, popupVp, popupState, popupSettled, finger, setTheme, originalAt };
