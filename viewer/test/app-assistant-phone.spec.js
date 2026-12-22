'use strict';

const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const line = (type, text, minute) => [type, text, new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString()];
const setting = (page, assistant) => page.evaluate(async (value) => {
  const res = await fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: value }) });
  if (!res.ok) throw new Error('preferences ' + res.status);
}, assistant);

async function navLauncher(page) {
  const launcher = page.locator('#app-nav > .wc-asst-float');
  await expect(launcher).toBeVisible();
  expect(await launcher.evaluate((el) => el.previousElementSibling?.matches('.needs-count'))).toBe(true);
  return launcher;
}

async function ownsCenter(locator) {
  await expect(locator).toBeVisible();
  await expect.poll(() => locator.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit === el || el.contains(hit);
  })).toBe(true);
}

async function clearConversation(page, latest) {
  await page.locator('#chat').evaluate((chat) => {
    let el = chat;
    while (el) { el.scrollTop = el.scrollHeight; el = el.parentElement; }
    window.scrollTo(0, document.body.scrollHeight);
  });
  await ownsCenter(page.locator('#chat').getByText(latest, { exact: true }));
  await ownsCenter(page.locator('#msg'));
}

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); });

test.describe('assistant phone spacing', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });

  for (const [name, count] of [['one', 1], ['thirty', 30]]) {
    test(`${name} messages and a later lead reply clear the button`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await setting(page, 'on');
      const thread = await ctx.make({ cli: 'claude' });
      const lines = Array.from({ length: count }, (_, i) => line('human', i === 0 ? 'Go ahead' : `Message ${i}`, i));
      await ctx.timedTranscript(thread.id, lines);
      await page.goto(`${ctx.server.url}/app/thread?id=${thread.id}`);
      await expect(page.locator('#chat')).toContainText(count === 1 ? 'Go ahead' : 'Message 29');
      await navLauncher(page);
      await clearConversation(page, count === 1 ? 'Go ahead' : 'Message 29');
      if (count === 1) {
        await ctx.timedTranscript(thread.id, [...lines, line('assistant', 'Lead reply arrived', 31)]);
        await expect(page.locator('#chat')).toContainText('Lead reply arrived', { timeout: 15000 });
        await clearConversation(page, 'Lead reply arrived');
      }
    });
  }

  for (const [name, width, height] of [['phone', 390, 844], ['desktop', 1280, 800]]) {
    test(`${name} padding stays equal across the assistant toggle`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      const thread = await ctx.make({ cli: 'claude' });
      await ctx.timedTranscript(thread.id, [line('human', 'Go ahead', 0)]);
      await page.goto(`${ctx.server.url}/app/thread?id=${thread.id}`);
      await expect(page.locator('#chat')).toContainText('Go ahead');
      await expect(page.locator('.wc-asst-float')).toHaveCount(0);
      const off = await page.locator('#chat').evaluate((el) => getComputedStyle(el).paddingBottom);
      await setting(page, 'on');
      await page.reload();
      const launcher = page.locator('.wc-asst-float');
      await expect(launcher).toBeVisible();
      if (name === 'phone') {
        await navLauncher(page);
        await clearConversation(page, 'Go ahead');
        expect(await launcher.evaluate((el) => !document.querySelector('#chat').contains(el))).toBe(true);
      } else {
        expect(await launcher.evaluate((el) => el.parentElement === document.body && getComputedStyle(el).position === 'fixed')).toBe(true);
      }
      await launcher.focus();
      await expect(launcher).toBeFocused();
      const on = await page.locator('#chat').evaluate((el) => getComputedStyle(el).paddingBottom);
      expect(on).toBe(off);
      await setting(page, 'off');
      await page.reload();
      await expect(page.locator('#chat')).toContainText('Go ahead');
      await expect(page.locator('.wc-asst-float')).toHaveCount(0);
      expect(await page.locator('#chat').evaluate((el) => getComputedStyle(el).paddingBottom)).toBe(off);
    });
  }
});

test('jump to latest remains clickable above a long thread', { tag: '@firefox' }, async ({ page }) => {
  await signIn(page, ctx); await page.setViewportSize({ width: 390, height: 844 });
  await setting(page, 'on');
  const thread = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(thread.id, Array.from({ length: 80 }, (_, i) => line('human', `Message ${i}`, i)));
  await page.goto(`${ctx.server.url}/app/thread?id=${thread.id}`);
  await expect(page.locator('#chat')).toContainText('Message 79');
  await navLauncher(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  const jump = page.locator('#jump-bottom');
  await expect(jump).toBeVisible();
  await expect.poll(() => jump.evaluate((j) => {
    const a = j.getBoundingClientRect(), b = document.querySelector('.wc-asst-float').getBoundingClientRect();
    return document.elementFromPoint(a.left + a.width / 2, a.top + a.height / 2)?.closest('button') === j && (b.bottom <= a.top || b.top >= a.bottom || b.right <= a.left || b.left >= a.right);
  })).toBe(true);
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r7-jump.png` });
  await jump.click();
  await expect(jump).toBeHidden();
  await clearConversation(page, 'Message 79');
});
