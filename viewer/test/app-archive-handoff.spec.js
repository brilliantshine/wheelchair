'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { archiveFixture, RECEIPT_STATUS } = require('./helpers/archive-confirm-fixture');

test('archived structured handoff displays its literal body and target link', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    const made = await ctx.make({ cli: 'claude', title: 'Handoff archive' });
    const body = '[wc:project-lead] literal\n\n[attached: /fake/not-a-file]';
    await archiveFixture(page, made.id, { fields: { archived: true, archived_at: '2030-01-01T00:00:00Z', archive_status: RECEIPT_STATUS(2), kept_files: ['1-proof.txt'], archived_queue: [{ text: body, by: 'project-lead', at: '2030-01-01T00:00:01Z', state: 'unsent', attachments: [{ file: '1-proof.txt', name: 'proof.txt' }] }] } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const bubble = page.locator('#chat .archived-queue');
    await expect(bubble).toContainText(body, { useInnerText: false });
    await expect(bubble.locator('.by-assistant')).toHaveText('From your project lead');
    await expect(page.locator('#chat a.sent-file')).toHaveAttribute('href', `/wheelchair/api/threads/${made.id}/files/1-proof.txt`);
    if (process.env.T12_SCREENSHOT) await page.screenshot({ path: process.env.T12_SCREENSHOT });
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});

test('a finished Archive shows the private copies and their folder', async ({ page }) => {
  const ctx = await startWorld({ allowReset: true });
  try {
    await signIn(page, ctx);
    const made = await ctx.make({ cli: 'claude', title: 'Private copies' });
    const folder = '/state/base-switches/copies/abc/archive/wc-abc-lead-0123456789ab';
    const status = require('../app/archive-confirmed').publicStatus({ archived: true, archived_at: '2030-01-01T00:00:00Z', archive: { copies: [{ folder, files: ['.env'] }] } });
    await archiveFixture(page, made.id, { fields: { archived: true, archived_at: '2030-01-01T00:00:00Z', archive_status: status } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const box = page.locator('#head .archive-status.complete');
    await expect(box).toContainText('Private copies outside git, not saved on the branch: .env.');
    await expect(box.locator('.archive-reasons code')).toHaveText(folder);
  } finally {
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await ctx.close();
  }
});
