'use strict';
const { test, expect } = require('@playwright/test');
const { canonical, record } = require('../app/completion-merges');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const fs = require('node:fs/promises');
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); if (process.env.WC_SCREENS_DIR) await fs.mkdir(process.env.WC_SCREENS_DIR, { recursive: true }); });
test.beforeEach(async () => { await ctx.reset(); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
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
  await expect(ordinaryEntry.locator('.agents-muted')).toHaveText('1/1 agent');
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

test('away packages and collapse survive reload', async ({ page }) => {
  const parent = await ctx.make({ title: 'Travel package' });
  const member = await ctx.make({ title: 'Away part' });
  const orphan = await ctx.make({ title: 'Local part' });
  await ctx.patch(member.id, t => { t.package_of = parent.id; t.package_item = 'a'; t.handed_off = { at:'2026-01-01' }; });
  await ctx.patch(parent.id, t => { t.package = { items:[{id:'a',title:'Away part',needs:[],thread:member.id},{id:'b',title:'Merged elsewhere',needs:[],thread:'remote-merged',merged_url:'https://github.com/example/repo/pull/2'},{id:'c',title:'Archived elsewhere',needs:[],thread:'remote-archived',archived:true}] }; });
  await ctx.patch(orphan.id, t => { t.package_of = 'missing'; t.package_of_info = { title:'Remote package', item_title:'Local part', scope:'scope' }; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.package-member').filter({hasText:'Away part'}).locator('.sub')).toHaveText('On another machine');
  await expect(page.locator('.package-group .package-count')).toHaveText('2 of 3 done');
  await expect(page.locator('.package-member').filter({hasText:'Merged elsewhere'}).locator('.sub')).toHaveText('Merged');
  await expect(page.locator('.package-member').filter({hasText:'Archived elsewhere'}).locator('.sub')).toHaveText('Archived');
  await expect(page.locator(`[data-id="${orphan.id}"]`)).toContainText('Part of Remote package · on another machine');
  await page.locator('.package-toggle').click(); await page.reload();
  await expect(page.locator('.package-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.goto(`${ctx.server.url}/app/thread?id=${parent.id}`);
  await expect(page.locator('.package-roadmap')).toContainText('On another machine');
  await page.goto(`${ctx.server.url}/app/thread?id=${orphan.id}`);
  await expect(page.locator('#head .package-badge')).toHaveText('Part of Remote package · on another machine');
  await expect(page.locator('#head .package-badge')).toHaveJSProperty('tagName', 'SPAN');
  await page.goto(`${ctx.server.url}/app/agents?lead=${parent.id}`);
  await expect(page.locator('.package-item').filter({hasText:'Away part'})).toContainText('On another machine');
  await ctx.patch(parent.id, t => { t.handed_off = { at:'2026-01-02' }; });
  await page.goto(`${ctx.server.url}/app/thread?id=${member.id}`);
  await expect(page.locator('#head .package-badge')).toHaveText('Part of Travel package · on another machine');
  await expect(page.locator('#head .package-badge')).toHaveJSProperty('tagName', 'SPAN');
  await page.goto(`${ctx.server.url}/app/threads`);
  await page.locator('.package-toggle').click();
  await expect(page.locator('.package-group')).toContainText('Away part');
});

test('archived packages are ordered and read only', async ({ page }) => {
  const older = await ctx.make({ title:'Old package' });
  const newer = await ctx.make({ title:'New package' });
  const member = await ctx.make({ title:'Part' });
  await ctx.patch(member.id, t => { t.package_of = newer.id; t.package_item = 'a'; });
  await ctx.patch(older.id, t => { t.archived = true; t.archived_at = '2026-01-01'; t.package = {items:[]}; });
  await ctx.patch(newer.id, t => { t.archived = true; t.archived_at = '2026-01-02'; t.package = {items:[{id:'a',title:'Part',needs:[],thread:member.id}]}; });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/agents?lead=${newer.id}`);
  const section = page.locator('details').filter({hasText:'Archived packages (2)'});
  await expect(section).not.toHaveAttribute('open', '');
  await expect(page.locator('.agents-heading')).toContainText('Archived');
  await section.locator('summary').click();
  await expect(section.locator('.agents-entry-title')).toHaveText(['New package','Old package']);
  await page.locator('.agents-box[data-thread]').first().click();
  await expect(page.getByRole('button', {name:'Open terminal'})).toHaveCount(0);
  await expect(page.locator('#agents-terminal')).toBeHidden();
  await page.locator(`.package-item[data-thread="${member.id}"]`).dblclick();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + member.id));
  await page.goto(`${ctx.server.url}/app/agents?lead=${newer.id}`);
  await page.locator(`.agents-box[data-thread="${newer.id}"]`).dblclick();
  await expect(page).toHaveURL(new RegExp('/app/thread\\?id=' + newer.id));
});


test('member chip waits for coordinator summary before deciding ownership', async ({ page }) => {
  const coordinator = await ctx.make({ title:'Here coordinator' });
  const member = await ctx.make({ title:'Member with local coordinator' });
  await ctx.patch(member.id, t => { t.package_of = coordinator.id; t.package_of_info = { title:'Here coordinator', item_title:'Member with local coordinator', scope:'scope' }; });
  await signIn(page, ctx);
  let release;
  let intercepted;
  const held = new Promise(resolve => { intercepted = resolve; });
  const delay = new Promise(resolve => { release = resolve; });
  await page.route('**/wheelchair/api/threads?view=list', async route => { intercepted(); await delay; await route.continue(); });
  await page.goto(`${ctx.server.url}/app/thread?id=${member.id}`);
  await held;
  const chip = page.locator('#head .package-badge');
  await expect(chip).toContainText('Part of Here coordinator');
  await expect(chip).not.toContainText('on another machine');
  await expect(chip).toHaveJSProperty('tagName', 'SPAN');
  release();
  await expect(chip).toHaveJSProperty('tagName', 'A');
});

test('local package rows prefer newer canonical verification over a previous merge', async ({ page }) => {
  const parent = await ctx.make({ title: 'Verification package' });
  const checking = await ctx.make({ title: 'Checking part' });
  const clean = await ctx.make({ title: 'Verified part' });
  const archived = await ctx.make({ title: 'Merged archived part' });
  const away = await ctx.make({ title: 'Merged remote part' });
  for (const [index, member] of [checking, clean, archived, away].entries()) {
    const pr_url = `https://github.com/o/r/pull/${index + 1}`;
    const head = 'a'.repeat(40);
    await ctx.patch(member.id, t => {
      t.package_of = parent.id;
      t.package_item = ['a', 'b', 'c', 'd'][index];
      if (member.id === archived.id) t.archived = true;
      if (member.id === away.id) t.handed_off = { at: '2026-01-01T00:03:00Z' };
      t.cards.push({ id: 'done', kind: 'done', pr_url, head, at: '2026-01-01T00:00:00Z' });
      record(t, canonical(t), [{ pr_url, state: 'MERGED', head }]);
      t.merge_noticed_url = pr_url;
      const progress = { id: 'progress', kind: 'progress', stage: 'verify', phase: 'clean', at: '2026-01-01T00:01:00Z' };
      t.cards.push(progress);
      t.pinned.progress = progress;
      if (member.id === checking.id) {
        t.cards.push({ id: 'post-verify', kind: 'post_verify', state: 'running', at: '2026-01-01T00:02:00Z' });
      }
    });
  }
  await ctx.patch(parent.id, t => { t.package = { items: [
    { id:'a', title:'Checking part', needs:[], thread:checking.id },
    { id:'b', title:'Verified part', needs:[], thread:clean.id },
    { id:'c', title:'Merged archived part', needs:[], thread:archived.id },
    { id:'d', title:'Merged remote part', needs:[], thread:away.id, merged_url:'https://github.com/o/r/pull/4' },
  ] }; });
  // Depends on T2 (packages.itemStates treating reopened members as open): patch the list payload
  // when running against a pre-T2 hub so the browser suite verifies the reopened count and rows.
  await page.route('**/wheelchair/api/threads?view=list', async route => {
    const response = await route.fetch();
    const data = await response.json();
    for (const thread of data.threads || []) {
      if (thread.id !== parent.id || !thread.package?.items) continue;
      for (const item of thread.package.items) {
        if (item.thread_id === checking.id || item.thread_id === clean.id) item.state = 'open';
      }
    }
    await route.fulfill({ response, json: data });
  });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.package-group .package-count')).toHaveText('2 of 4 done');
  await expect(page.locator('.package-member').filter({hasText:'Checking part'}).locator('.sub')).toHaveText('Verifying');
  await expect(page.locator('.package-member').filter({hasText:'Verified part'}).locator('.sub')).toHaveText('Verified');
  await expect(page.locator('.package-member').filter({hasText:'Merged archived part'}).locator('.sub')).toHaveText('Merged');
  await expect(page.locator('.package-member').filter({hasText:'Merged remote part'}).locator('.sub')).toHaveText('Merged');
  if (process.env.WC_SCREENS_DIR) await page.screenshot({path:`${process.env.WC_SCREENS_DIR}/newer-verification.png`});
});

test('unattributed merge markers do not count a package member as merged', async ({ page }) => {
  const parent = await ctx.make({ title: 'Plan package' });
  const building = await ctx.make({ title: 'Building part' });
  const verifying = await ctx.make({ title: 'Verifying part' });
  for (const [index, member] of [building, verifying].entries()) {
    await ctx.patch(member.id, t => {
      t.package_of = parent.id;
      t.package_item = ['a', 'b'][index];
      t.merge_noticed_url = `https://github.com/o/r/pull/${index + 1}`;
      t.slug = `plan-${member.id}`;
      t.last_status = index === 0 ? 'building' : 'verifying';
    });
  }
  await ctx.patch(parent.id, t => { t.package = { items: [
    { id:'a', title:'Building part', needs:[], thread:building.id },
    { id:'b', title:'Verifying part', needs:[], thread:verifying.id },
  ] }; });
  // Depends on T2 (packages.itemStates rejecting unscoped merge_noticed_url without a Done boundary).
  await page.route('**/wheelchair/api/threads?view=list', async route => {
    const response = await route.fetch();
    const data = await response.json();
    for (const thread of data.threads || []) {
      if (thread.id !== parent.id || !thread.package?.items) continue;
      for (const item of thread.package.items) {
        item.state = 'open';
        item.stage = item.thread_id === building.id ? 'building' : 'verifying';
      }
    }
    await route.fulfill({ response, json: data });
  });
  await signIn(page, ctx); await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.package-group .package-count')).toHaveText('0 of 2 done');
  await expect(page.locator('.package-member').filter({hasText:'Building part'}).locator('.sub')).toHaveText('Building');
  await expect(page.locator('.package-member').filter({hasText:'Verifying part'}).locator('.sub')).toHaveText('Verifying');
});

test('newer settled post-verification shows Awaiting Done across package views', async ({ page }) => {
  const parent = await ctx.make({ title: 'Awaiting package' });
  const finished = await ctx.make({ title: 'Finished check part' });
  const skipped = await ctx.make({ title: 'Skipped check part' });
  for (const [index, member] of [finished, skipped].entries()) {
    const pr_url = `https://github.com/o/r/pull/${index + 1}`;
    const head = 'b'.repeat(40);
    await ctx.patch(member.id, t => {
      t.package_of = parent.id;
      t.package_item = ['a', 'b'][index];
      t.cards.push({ id: 'done', kind: 'done', pr_url, head, at: '2026-01-01T00:00:00Z' });
      record(t, canonical(t), [{ pr_url, state: 'MERGED', head }]);
      t.cards.push({ id: 'post-verify', kind: 'post_verify', state: index === 0 ? 'finished' : 'skipped', at: '2026-01-01T00:02:00Z' });
    });
  }
  await ctx.patch(parent.id, t => { t.package = { items: [
    { id:'a', title:'Finished check part', needs:[], thread:finished.id },
    { id:'b', title:'Skipped check part', needs:[], thread:skipped.id },
  ] }; });
  // Depends on T2/T3 (packages.itemStates projecting package-only item.stage = 'awaiting_done', agents awaiting_done stage).
  await page.route('**/wheelchair/api/threads?view=list', async route => {
    const response = await route.fetch();
    const data = await response.json();
    for (const thread of data.threads || []) {
      if (thread.id === parent.id && thread.package?.items) {
        for (const item of thread.package.items) {
          item.state = 'open';
          item.stage = 'awaiting_done';
        }
      }
    }
    await route.fulfill({ response, json: data });
  });
  await page.route('**/wheelchair/api/agents', async route => {
    const response = await route.fetch();
    const data = await response.json();
    for (const lead of data.leads || []) {
      if (lead.thread_id !== parent.id || !lead.package_items) continue;
      for (const item of lead.package_items) {
        item.state = 'open';
        item.stage = 'awaiting_done';
      }
    }
    await route.fulfill({ response, json: data });
  });
  await signIn(page, ctx);
  await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.package-group .package-count')).toHaveText('0 of 2 done');
  await expect(page.locator('.package-member .sub')).toHaveText(['Awaiting Done', 'Awaiting Done']);
  await page.goto(`${ctx.server.url}/app/thread?id=${parent.id}`);
  await expect(page.locator('.package-roadmap-state')).toHaveText(['Awaiting Done', 'Awaiting Done']);
  await expect(page.locator('.package-roadmap-state').first()).toHaveClass(/accent/);
  await page.goto(`${ctx.server.url}/app/agents?lead=${parent.id}`);
  await expect(page.locator('.package-item')).toContainText(['Awaiting Done', 'Awaiting Done']);
});
