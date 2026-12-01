'use strict';
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const fs = require('node:fs/promises');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); if (process.env.WC_SCREENS_DIR) await fs.mkdir(process.env.WC_SCREENS_DIR, { recursive: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); });
for (const [size, viewport] of [['phone', {width:390,height:844}], ['desktop', {width:1440,height:900}]]) {
  test.describe(size, () => {
    test.use({ viewport });
    test('package screens and navigation', async ({ page }) => {
      const coordinator = await ctx.make({ title: 'Package project' });
      const member = await ctx.make({ title: 'First part' });
      const archived = await ctx.make({ title: 'Archived part' });
      await ctx.patch(member.id, t => { t.package_of = coordinator.id; t.package_item = 'a'; t.lead_name = 'Ada'; t.slug = 'package-test-member'; t.last_status = 'implementing'; t.sessions[0].live = false; t.sessions[0].ended_at = '2020-01-01T00:00:00Z'; });
      await ctx.patch(archived.id, t => { t.package_of = coordinator.id; t.package_item = 'b'; t.archived = true; });
      await ctx.patch(coordinator.id, t => { t.package = { items: [ {id:'a',title:'First part',needs:[],thread:member.id}, {id:'b',title:'Archived part',needs:[],thread:archived.id}, {id:'c',title:'Not started part',needs:[],thread:null}, {id:'d',title:'Waiting part',needs:['a'],thread:null} ] }; });
      await signIn(page, ctx);
      await page.goto(`${ctx.server.url}/app/threads`);
      await expect(page.locator('.package-group')).toContainText('Archived part');
      await expect(page.locator('.package-group')).toContainText('Not started');
      await expect(page.locator('.package-archived')).toContainText('archived');
      await expect(page.locator('.package-member').filter({hasText:'First part'}).locator('.sub')).toHaveText('Building');
      await expect(page.locator('.package-archived .sub')).toHaveText('Archived');
      if (process.env.WC_SCREENS_DIR) await page.screenshot({path:`${process.env.WC_SCREENS_DIR}/sidebar-${size}.png`});
      await page.goto(`${ctx.server.url}/app/thread?id=${coordinator.id}`);
      await expect(page.locator('.package-roadmap')).toContainText('Waiting on #1');
      await expect(page.locator('.package-roadmap a')).toHaveCount(2);
      await expect(page.locator('.package-roadmap-row').filter({hasText:'First part'}).locator('.package-roadmap-state')).toHaveClass(/accent/);
      await expect(page.locator('.package-roadmap-row').filter({hasText:'Waiting part'}).locator('.package-roadmap-state')).toHaveClass(/warn/);
      await expect(page.locator('.package-roadmap-row').filter({hasText:'Archived part'})).toHaveClass(/package-roadmap-archived/);
      if (process.env.WC_SCREENS_DIR) await page.screenshot({path:`${process.env.WC_SCREENS_DIR}/coordinator-${size}.png`});
      await page.goto(`${ctx.server.url}/app/thread?id=${member.id}`);
      await expect(page.locator('#head')).toContainText('Part of Package project');
      if (process.env.WC_SCREENS_DIR) await page.screenshot({path:`${process.env.WC_SCREENS_DIR}/member-${size}.png`});
      await page.goto(`${ctx.server.url}/app/agents?lead=${coordinator.id}`);
      await expect(page.locator('.package-item')).toHaveCount(4);
      await expect(page.locator('.package-item')).toContainText(['First part','Archived part','Not started','Waiting on #1']);
      if (process.env.WC_SCREENS_DIR) await page.screenshot({path:`${process.env.WC_SCREENS_DIR}/agents-${size}.png`});
      await page.locator(`.package-item[data-thread="${member.id}"]`).dblclick();
      await expect(page).toHaveURL(new RegExp('lead=' + member.id));
      await expect(page.locator('.agents-thread')).toContainText('First part');
    });
  });
}

test('ordinary thread polling does not fetch package summaries', async ({ page }) => {
  const made = await ctx.make({ title: 'Ordinary' });
  await signIn(page, ctx);
  await page.goto('about:blank');
  let chats = 0, lists = 0;
  page.on('request', r => { if (r.url().includes(`/threads/${made.id}/chat`)) chats++; if (r.url().includes('/threads?view=list')) lists++; });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect.poll(() => chats, { timeout: 12000 }).toBeGreaterThanOrEqual(1);
  await expect.poll(() => lists, { timeout: 12000 }).toBeGreaterThanOrEqual(1);
  const initialLists = lists, initialChats = chats;
  await expect.poll(() => chats, { timeout: 15000 }).toBeGreaterThanOrEqual(initialChats + 2);
  expect(lists).toBe(initialLists);
});

test('unopened member is opened by its coordinator', async ({ page }) => {
  const parent = await ctx.make({ title: 'Coordinator' });
  const member = await ctx.make({ title: 'Unopened member' });
  await ctx.patch(member.id, t => { t.stub = true; t.sessions = []; t.package_of = parent.id; t.parent = parent.id; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${member.id}`);
  await expect(page.locator('#stub-open')).toContainText('Opened by the coordinator');
  await expect(page.locator('#stub-open').getByRole('button', { name: /^Open/ })).toHaveCount(0);
});

test('package coordinator entry is labeled in the Agents list', async ({ page }) => {
  const coordinator = await ctx.make({ title:'Package coordinator' });
  const ordinary = await ctx.make({ title:'Ordinary lead' });
  await ctx.patch(coordinator.id, t => { t.package = { items:[{id:'a',title:'A',needs:[],thread:null},{id:'b',title:'B',needs:[],thread:null},{id:'c',title:'C',needs:[],thread:null},{id:'d',title:'D',needs:[],thread:null}] }; t.slug = 'package-test-coordinator'; t.last_status = 'planning'; });
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/agents`);
  const entries = page.locator('.agents-sidebar .agents-entry');
  const packageEntry = entries.filter({has:page.locator('.agents-entry-title', {hasText:'Package coordinator'})});
  await expect(packageEntry.locator('.agents-entry-top strong')).toHaveText('Coordinator');
  await expect(packageEntry.locator('.agents-entry-top .agents-tag')).toHaveText('Package');
  await expect(packageEntry.locator('.agents-muted')).toHaveText('Package · 4 members');
  await expect(packageEntry).not.toContainText('Idea');
  const ordinaryEntry = entries.filter({has:page.locator('.agents-entry-title', {hasText:'Ordinary lead'})});
  await expect(ordinaryEntry.locator('.agents-entry-top strong')).not.toHaveText('Coordinator');
  await expect(ordinaryEntry.locator('.agents-entry-top .agents-tag')).not.toHaveText('Package');
  await expect(ordinaryEntry.locator('.agents-muted')).toHaveText('Idea · 1 agent');
});

test('package closing cards and package offer', async ({ page }) => {
  const made = await ctx.make({ title: 'Package' });
  await ctx.patch(made.id, t => { t.cards.push({ id:'finish-card', kind:'package_done', title:'Complete', shipped:['Alpha shipped', 'Beta shipped'], at:'2026-01-01T00:00:00Z' }, { id:'stop-card', kind:'package_done', title:'Stopped', abandoned:true, shipped:['Gamma shipped'], at:'2026-01-02T00:00:00Z' }); });
  const offer = await ctx.post(made.id, { kind:'offer', summary:'A package', package:true });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('.card-package_done').filter({hasText:'Package finished'}).locator('li')).toHaveText(['Alpha shipped','Beta shipped']);
  await expect(page.locator('.card-package_done').filter({hasText:'Package stopped'})).toContainText('Gamma shipped');
  const pinned = page.getByLabel('Pinned');
  await expect(pinned.getByRole('button', {name:'Keep talking first'})).toBeVisible();
  await pinned.getByRole('button', {name:'Take it on as a package'}).click();
  await expect.poll(async () => { const t = JSON.parse(await fs.readFile(`${ctx.state}/threads/${made.id}.json`, 'utf8')); return JSON.stringify(t.queues || {}); }).toContain(`[card ${offer.id}] picked: take it on as a package`);
});

test('archived coordinator group and package node navigation', async ({ page }) => {
  const coordinator = await ctx.make({ title:'Archived coordinator' });
  const member = await ctx.make({ title:'Archived member' });
  await ctx.patch(member.id, t => { t.package_of = coordinator.id; t.archived = true; });
  await ctx.patch(coordinator.id, t => { t.archived = true; t.package = { items:[{id:'a',title:'Archived member',needs:[],thread:member.id},{id:'b',title:'Unopened item',needs:[],thread:null}] }; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.package-group')).toHaveCount(0);
  await page.getByRole('button', {name:'Archived', exact:true}).click();
  await expect(page.locator('.package-group')).toContainText('Archived coordinator');
  await ctx.patch(coordinator.id, t => { t.archived = false; });
  await page.goto(`${ctx.server.url}/app/agents?lead=${coordinator.id}`);
  await expect(page.locator('.package-item')).toHaveCount(2);
  const before = page.url(); await page.locator('.package-item').filter({hasText:'Unopened item'}).dblclick(); await page.waitForTimeout(500); expect(page.url()).toBe(before);
  await page.locator(`.package-item[data-thread="${member.id}"]`).dblclick();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + member.id));
});
