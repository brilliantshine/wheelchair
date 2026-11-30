'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const fs = require('node:fs/promises');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); await fs.mkdir('/tmp/wc-t4-screens', { recursive: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); });
for (const [size, viewport] of [['phone', {width:390,height:844}], ['desktop', {width:1440,height:900}]]) {
  test.describe(size, () => {
    test.use({ viewport });
    test('package screens and navigation', async ({ page }) => {
      const coordinator = await ctx.make({ title: 'Package project' });
      const member = await ctx.make({ title: 'First part' });
      const archived = await ctx.make({ title: 'Archived part' });
      await ctx.patch(member.id, t => { t.package_of = coordinator.id; t.package_item = 'a'; t.lead_name = 'Ada'; t.sessions[0].live = false; t.sessions[0].ended_at = '2020-01-01T00:00:00Z'; });
      await ctx.patch(archived.id, t => { t.package_of = coordinator.id; t.package_item = 'b'; t.archived = true; });
      await ctx.patch(coordinator.id, t => { t.package = { items: [ {id:'a',title:'First part',needs:[],thread:member.id}, {id:'b',title:'Archived part',needs:[],thread:archived.id}, {id:'c',title:'Not started part',needs:[],thread:null}, {id:'d',title:'Waiting part',needs:['a'],thread:null} ] }; });
      await signIn(page, ctx);
      await page.goto(`${ctx.server.url}/app/threads`);
      await expect(page.locator('.package-group')).toContainText('Archived part');
      await expect(page.locator('.package-group')).toContainText('Not started');
      await expect(page.locator('.package-archived')).toContainText('archived');
      await page.screenshot({path:`/tmp/wc-t4-screens/sidebar-${size}.png`});
      await page.goto(`${ctx.server.url}/app/thread?id=${coordinator.id}`);
      await expect(page.locator('.package-roadmap')).toContainText('Waiting on #1');
      await expect(page.locator('.package-roadmap a')).toHaveCount(2);
      await page.screenshot({path:`/tmp/wc-t4-screens/coordinator-${size}.png`});
      await page.goto(`${ctx.server.url}/app/thread?id=${member.id}`);
      await expect(page.locator('#head')).toContainText('Part of Package project');
      await page.screenshot({path:`/tmp/wc-t4-screens/member-${size}.png`});
      await page.goto(`${ctx.server.url}/app/agents?lead=${coordinator.id}`);
      await expect(page.locator('.package-item')).toHaveCount(4);
      await expect(page.locator('.package-item')).toContainText(['First part','Archived part','Not started','Waiting on #1']);
      await page.screenshot({path:`/tmp/wc-t4-screens/agents-${size}.png`});
      await page.locator(`.package-item[data-thread="${member.id}"]`).dblclick();
      await expect(page).toHaveURL(new RegExp('lead=' + member.id));
      await expect(page.locator('.agents-thread')).toContainText('First part');
    });
  });
}
