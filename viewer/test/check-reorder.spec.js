'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { api } = require('./helpers/app');
const { compositeDoneHead } = require('../app/multi-repo');

test('Check actions follow canonical multi-repo completion evidence', async ({ page }) => {
  const ctx = await startWorld();
  try {
    const { id } = await ctx.make({ cli: 'claude' });
    await ctx.transcript(id);
    const prs = [
      { repo: 'one', pr_url: 'https://github.com/o/one/pull/1', head: 'a'.repeat(40) },
      { repo: 'two', pr_url: 'https://github.com/o/two/pull/2', head: 'b'.repeat(40) },
    ];
    const reversed = [...prs].reverse();
    const now = new Date().toISOString();
    await ctx.patch(id, thread => {
      thread.multi_repo = { id: 'reorder', name: 'Reorder', primary: 'one', repos: [
        { alias: 'one', path: '/tmp/fixture-one', origin_slug: 'o/one', default_branch: 'main' },
        { alias: 'two', path: '/tmp/fixture-two', origin_slug: 'o/two', default_branch: 'main' },
      ] };
      thread.cards.push({ kind: 'done', id: 'initial-done', title: 'Initial completion', at: now, created_at: now, can_do: [], left_as_is: [], verification: 'quick', head: compositeDoneHead(prs), prs });
      thread.cards.push({ id: 'reorder-check', kind: 'check', head: compositeDoneHead(prs), at: now, created_at: now, update: 'Try totals', steps: [{ where: 'app', do: 'Open totals', see: 'Total is right', agent: 'broken', note: 'Total is wrong' }] });
      thread.cards.push({ ...thread.cards.find(card => card.id === 'initial-done'), id: 'cosmetic-done', title: 'Clarified completion', head: compositeDoneHead(reversed), prs: reversed });
    });
    await signIn(page, ctx);
    await page.goto(ctx.server.url + '/app/thread?id=' + id);
    await expect(page.getByRole('button', { name: 'Fix it now' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Leave it' })).toBeVisible();
    await page.getByRole('button', { name: 'Fix it now' }).scrollIntoViewIfNeeded();
    if (process.env.WC_R26_SCREENSHOT) await page.screenshot({ path: process.env.WC_R26_SCREENSHOT });
    await ctx.patch(id, thread => {
      const changed = [{ ...prs[0], head: 'c'.repeat(40) }, prs[1]];
      thread.cards.push({ ...thread.cards.find(card => card.id === 'initial-done'), id: 'changed-done', title: 'Changed completion', head: compositeDoneHead(changed), prs: changed });
    });
    await page.reload();
    await expect(page.getByText('Changed completion', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Fix it now' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Leave it' })).toHaveCount(0);
    expect((await api(ctx, '/threads/' + id + '/cards/reorder-check/press', { method: 'POST', body: { action: 'fix' } })).status).toBe(422);
    await ctx.patch(id, thread => { thread.cards = thread.cards.filter(card => card.id !== 'changed-done'); });
    await page.reload();
    const response = page.waitForResponse(r => r.url().includes('/cards/reorder-check/press') && r.request().method() === 'POST');
    await page.getByRole('button', { name: 'Fix it now' }).click();
    expect((await response).status()).toBe(202);
  } finally { await ctx.close(); }
});
