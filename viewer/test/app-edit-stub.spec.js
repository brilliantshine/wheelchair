'use strict';
const { test, expect } = require('@playwright/test');
const fs = require('node:fs/promises');
const { startWorld, signIn } = require('./helpers/app-threads-world');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); await fs.mkdir('/tmp/wc-87566a859b83-t2-shots', { recursive: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
test.afterAll(async () => { await ctx?.close(); });
async function setup(page, attachments = []) {
  const t = await ctx.make({ title: 'Improve the project board' });
  await ctx.patch(t.id, x => { x.stub = true; x.sessions = []; x.context = 'Make the project board easier to scan.' + (attachments.length ? '\n\n' + attachments.map(p => `[attached: ${p}]`).join('\n') : ''); x.stub_attachments = attachments; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${t.id}`);
  await expect(page.locator('#stub-open')).toContainText('This thread has not started'); return t;
}
const card = page => page.locator('#stub-open');
const edit = page => card(page).getByRole('button', { name: 'Edit', exact: true });
const save = page => card(page).getByRole('button', { name: /^Save/ });
test('1 desktop view and save', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 }); await setup(page, ['board-sketch.png', 'notes.md']);
  await expect(edit(page)).toBeVisible(); await expect(card(page).getByRole('button', { name: 'Open and start' })).toBeVisible();
  await expect(card(page).locator('.stub-attach-list')).toContainText('[attached: board-sketch.png]');
  await page.screenshot({ path: '/tmp/wc-87566a859b83-t2-shots/desktop-view.png' });
  await edit(page).click(); await expect(card(page).locator('.stub-attach-note')).toHaveText('2 attached files will be kept');
  await page.screenshot({ path: '/tmp/wc-87566a859b83-t2-shots/desktop-edit.png' });
  await page.locator('#stub-edit-title').fill('A better board'); await page.locator('#stub-edit-text').fill('Updated message'); await save(page).click();
  await expect(page.locator('#head')).toContainText('A better board'); await expect(card(page)).toContainText('Updated message'); await expect(card(page).locator('.stub-attach-list')).toContainText('notes.md');
  await expect(page.locator('.col-list')).toContainText('A better board');
});
test('2 phone layout and save', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await setup(page, ['board-sketch.png']); await edit(page).click();
  await expect(card(page).locator('.stub-attach-note')).toHaveText('1 attached file will be kept');
  await page.screenshot({ path: '/tmp/wc-87566a859b83-t2-shots/phone-edit.png' });
  expect(await save(page).evaluate(e => e.getBoundingClientRect().height)).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.locator('#stub-edit-text').fill('Phone edit'); await save(page).click(); await expect(card(page)).toContainText('Phone edit');
});
test('3 polling preserves draft and focus; cancel discards', async ({ page }) => {
  await setup(page); await edit(page).click(); const text = page.locator('#stub-edit-text'); await text.fill('Unsaved'); await text.focus(); await page.waitForTimeout(2500); await expect(text).toBeFocused(); await expect(text).toHaveValue('Unsaved'); await card(page).getByRole('button', { name: 'Cancel' }).click(); await expect(card(page)).not.toContainText('Unsaved');
});
test('4 custom validation', async ({ page }) => {
  await setup(page); await edit(page).click(); const title = page.locator('#stub-edit-title'), text = page.locator('#stub-edit-text'), alert = card(page).getByRole('alert');
  await title.fill(' '); await save(page).click(); await expect(alert).toHaveText('Title is required'); await expect(title).toHaveValue(' ');
  await title.fill('x'.repeat(81)); await save(page).click(); await expect(alert).toHaveText('Title must be 80 characters or fewer');
  await title.fill('Valid'); await text.fill(' '); await save(page).click(); await expect(alert).toHaveText('A stub needs a message'); await expect(text).toHaveValue(' ');
});
test('5 concurrent addition supports cancel and overwrite', async ({ page }) => {
  const t = await setup(page); await edit(page).click(); await page.locator('#stub-edit-text').fill('My draft');
  await ctx.patch(t.id, x => { x.context += '\n\nAdded from "Other thread": peer addition'; });
  await save(page).click(); await expect(card(page).locator('.stub-conflict')).toContainText('Another thread added'); await expect(card(page).locator('.stub-conflict')).toContainText('peer addition'); await expect(page.locator('#stub-edit-text')).toHaveValue('My draft');
  await card(page).getByRole('button', { name: 'Cancel' }).click(); await expect(card(page)).toContainText('peer addition');
  await edit(page).click(); await page.locator('#stub-edit-text').fill('My final draft'); await ctx.patch(t.id, x => { x.context += '\n\nAlso came up in "Another": more'; }); await save(page).click(); await expect(save(page)).toHaveText('Save and overwrite'); await save(page).click(); await expect(card(page)).toContainText('My final draft');
});
test('6 archived draft recovery', async ({ page }) => {
  const t = await setup(page); await edit(page).click(); await page.locator('#stub-edit-title').fill('Unsaved title'); await page.locator('#stub-edit-text').fill('Unsaved text'); await ctx.patch(t.id, x => { x.archived = true; });
  await expect(card(page).locator('.warn')).toContainText('no longer be edited', { timeout: 10000 }); await expect(page.locator('#stub-edit-title')).toHaveValue('Unsaved title'); await expect(page.locator('#stub-edit-text')).toHaveAttribute('readonly', ''); await expect(save(page)).toHaveCount(0); await expect(card(page).getByRole('button', { name: 'Copy' })).toHaveCount(0); await card(page).getByRole('button', { name: 'Dismiss' }).click(); await expect(card(page)).toBeHidden();
});
test('7 package and opened stubs cannot be edited', async ({ page }) => {
  const t = await setup(page); await ctx.patch(t.id, x => { x.package_of = 'coordinator'; }); await expect(edit(page)).toHaveCount(0, { timeout: 10000 });
  await ctx.patch(t.id, x => { x.package_of = null; }); await expect(edit(page)).toBeVisible({ timeout: 10000 }); await card(page).getByRole('button', { name: 'Open and start' }).click(); await expect(edit(page)).toHaveCount(0);
});
