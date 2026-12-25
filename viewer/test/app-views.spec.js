'use strict';

// Features, Agents and Terminal pages against a real server (Spec "Views"), at phone and
// desktop width. Server and fake machine services come from helpers/app-views-setup.js.
const { test, expect } = require('@playwright/test');
const { buildAgents } = require('../app/agents.js');
const { terminalMachine } = require('./helpers/app-terminal-machine.js');
const { closeViews, installPollHook, openPage, setupTerminal, setupViews, triggerPolls } = require('./helpers/app-views-setup.js');

async function mockManagedTyping(page, name, pane = 'fake pane') {
  const calls = []; let owner = null, revision = 0;
  const state = (view, generation) => ({ session_instance: 'instance', pane_generation: 1, epoch: 'boot', revision, state: !owner ? 'idle' : owner.view === view && owner.generation === generation ? 'owned' : 'busy' });
  await page.route(`**/api/sessions/${name}/pane*`, route => {
    const url = new URL(route.request().url());
    return route.fulfill({ json: { pane, typing: state(url.searchParams.get('typing_view'), url.searchParams.get('typing_generation')) } });
  });
  await page.route(`**/api/sessions/${name}/typing`, route => {
    const body = route.request().postDataJSON(); calls.push(body);
    if (body.op === 'acquire') { owner = body; revision++; }
    if (body.op === 'release' && owner?.generation === body.generation) { owner = null; revision++; }
    if (body.op === 'rotate') { owner = { ...body, generation: body.next_generation }; revision++; }
    return route.fulfill({ json: { ok: true, typing: state(body.view, body.op === 'rotate' ? body.next_generation : body.generation) } });
  });
  return calls;
}

const VIEWPORTS = {
  phone: { width: 360, height: 844 },
  desktop: { width: 1280, height: 800 },
};

let context;
test.beforeAll(async () => { context = await setupViews(); });
test.afterAll(async () => { await closeViews(context); });
test.beforeEach(async ({ page }) => installPollHook(page));
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

for (const [label, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(label, () => {
    test.use({ viewport });

    async function noSideScroll(page) {
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      expect(overflow).toBeLessThanOrEqual(0);
    }

    test('features are grouped by status', async ({ page }) => {
      await openPage(page, context, '/app/projects');
      const canonical = [
        ['idea', 'Idea', 'idea-one'],
        ['planning', 'Planning', 'plan-one'],
        ['review', 'Review', 'review-one'],
        ['ready', 'Ready to build', null],
        ['building', 'Building', 'build-one'],
        ['verifying', 'Verifying', 'verify-one'],
        ['verified', 'Verified', 'verified-one'],
        ['done', 'Done', 'done-one'],
        ['merged', 'Merged', 'merged-one'],
      ];
      const groups = page.locator('#groups .v-group');
      await expect(groups).toHaveCount(9);
      expect(await groups.evaluateAll(els => els.map(e => e.dataset.stage))).toEqual(canonical.map(c => c[0]));
      for (const [stage, heading, slug] of canonical) {
        const group = page.locator(`section[data-stage="${stage}"]`);
        await expect(group.locator('.stage-head h3')).toHaveText(heading);
        await expect(group.locator('.stage-count')).toHaveText(slug ? '1' : '0');
        if (slug) {
          await expect(group.locator('.feature')).toHaveCount(1);
          await expect(group).toContainText(slug);
          const link = group.locator('.feature a');
          const id = context.seed.made[slug].id;
          await expect(link).toHaveAttribute('href', `/wheelchair/app/thread?id=${id}`);
        } else {
          await expect(group).toHaveClass(/\bempty\b/);
          await expect(group.locator('.v-list')).toHaveCount(0);
          await expect(group.locator('.feature')).toHaveCount(0);
        }
      }
      await noSideScroll(page);
    });


    test('projects show canonical finished groups and readable needs', async ({ page }) => {
      await page.route('**/api/threads?view=list', r => r.fulfill({ json: { threads: [{ id: 'r', project: '/p', machine: 'hub', slug: 'ready' }, { id: 'm', project: '/p', machine: 'hub', slug: 'merged' }, { id: 'v', project: '/p', machine: 'hub', slug: 'verified' }] } }));
      const needs = ['reach', 'permit', 'command', 'sudo'].map((kind, i) => ({ thread_id: 'v', card_id: String(i), kind, title: kind }));
      await page.route('**/api/features', r => r.fulfill({ json: { idea: [], ready: [{ id: 'r', project: '/p', slug: 'ready', label: 'Ready to build' }], verified: [{ id: 'v', project: '/p', slug: 'verified', label: 'Verified' }], merged: [{ id: 'm', project: '/p', slug: 'merged', label: 'Merged' }], needs } }));
      await openPage(page, context, '/app/projects');
      await expect(page.locator('[data-stage="ready"] .feature-state')).toHaveText('Ready to build');
      await expect(page.locator('[data-stage="verified"] .feature-state')).toHaveText('Verified');
      await expect(page.locator('[data-stage="merged"] .feature-state')).toHaveText('Merged');
      await expect(page.locator('.side-count').filter({ hasText: '2 · 4 need you' }).first()).toHaveText('2 · 4 need you');
      for (const label of ['Cross-project', 'Pull request', 'Run command', 'Run as root']) await expect(page.locator('#needs')).toContainText(label);
    });

    test('agents show canonical lead and package stages', async ({ page }) => {
      const session = { name: 'lead', role: 'lead', state: 'idle', children: [] };
      const leads = ['ready', 'verified', 'merged', null].map((stage, i) => ({ thread_id: String(i), thread_title: 'Lead ' + i, lead_name: 'Lead', stage, counts: { total: 1 }, session }));
      leads.push({ thread_id: 'pkg', thread_title: 'Package', counts: { total: 1 }, session, package_items: [{ title: 'Ready item', state: 'open', stage: 'ready' }, { title: 'Verified item', state: 'open', stage: 'verified' }, { title: 'Merged item', state: 'open', stage: 'merged' }, { title: 'New item', state: 'open', stage: null }] });
      await page.route('**/api/agents', r => r.fulfill({ json: { leads, machines: [] } }));
      await openPage(page, context, '/app/agents?lead=pkg');
      await expect(page.locator('.agents-entry').filter({ hasText: 'Lead 0' })).toContainText('Ready to build · 1/1 agent');
      await expect(page.locator('.agents-entry').filter({ hasText: 'Lead 1' })).toContainText('Verified · 1/1 agent');
      await expect(page.locator('.agents-entry').filter({ hasText: 'Lead 2' })).toContainText('Merged · 1/1 agent');
      await expect(page.locator('.agents-entry').filter({ hasText: 'Lead 3' }).locator('.agents-muted')).toHaveText('1/1 agent');
      for (const [title, stage] of [['Ready item', 'Ready to build'], ['Verified item', 'Verified'], ['Merged item', 'Merged'], ['New item', 'Not started']]) await expect(page.locator('.agents-box').filter({ hasText: title })).toContainText(stage);
    });

    test('the Needs you strip lists open cards with links to them', async ({ page }) => {
      await openPage(page, context, '/app/projects');
      const strip = page.locator('#needs');
      await expect(strip).toBeVisible();
      await expect(strip.locator('.need')).toHaveCount(2);
      const { question, approval, made } = context.seed;
      const questionLink = strip.locator('.need[data-kind="question"] a');
      await expect(questionLink).toContainText('Who does a stuck worker ask?');
      await expect(questionLink).toHaveAttribute(
        'href', `/wheelchair/app/thread?id=${made['plan-one'].id}#card-${question.id}`);
      await expect(strip.locator('.need[data-kind="approval"] a')).toHaveAttribute(
        'href', `/wheelchair/app/thread?id=${made['review-one'].id}#card-${approval.id}`);
    });

    test('wide and narrow agent trees open centred', { tag: '@firefox' }, async ({ page }) => {
      test.skip(label !== 'desktop');
      const makeLead = count => ({
        name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working',
        children: Array.from({ length: count }, (_, i) => ({ name: `wc-a-worker-${i}`, role: 'worker', display_title: `Worker ${i}`, live: true, state: 'working', children: [] })),
      });
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', counts: { total: 6 }, session: makeLead(5), asides: [] }], machines: [] } }));
      await openPage(page, context, '/app/agents?lead=a');
      const tree = page.locator('.agents-tree');
      await expect(tree.locator('.agents-box')).toHaveCount(6);
      await expect(page.locator('.agents-tree .agents-children > .agents-branch .agents-box').first()).toBeVisible();
      const wide = await page.evaluate(() => {
        const tree = document.querySelector('.agents-tree');
        const first = tree.querySelector('.agents-sizer > .agents-branch > .agents-box').getBoundingClientRect();
        return { tree: tree.getBoundingClientRect().toJSON(), first: first.toJSON(), scrollWidth: tree.scrollWidth, clientWidth: tree.clientWidth };
      });
      expect(Math.abs(wide.first.left + wide.first.width / 2 - wide.tree.left - wide.tree.width / 2)).toBeLessThanOrEqual(2);
      expect(wide.scrollWidth).toBeGreaterThan(wide.clientWidth);
      await tree.evaluate(node => { node.scrollLeft = node.scrollWidth; });
      const lastRight = await page.locator('.agents-children > .agents-branch .agents-box').last().evaluate(node => node.getBoundingClientRect().right);
      const treeRight = await tree.evaluate(node => node.getBoundingClientRect().right);
      expect(lastRight).toBeLessThanOrEqual(treeRight + 1);

      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', counts: { total: 3 }, session: makeLead(2), asides: [] }], machines: [] } }));
      await page.reload();
      await expect(page.locator('.agents-tree .agents-box')).toHaveCount(3);
      await expect(page.locator('.agents-tree .agents-sizer > .agents-branch > .agents-box')).toBeVisible();
      const centered = await page.evaluate(() => {
        const tree = document.querySelector('.agents-tree').getBoundingClientRect();
        const lead = document.querySelector('.agents-tree .agents-sizer > .agents-branch > .agents-box').getBoundingClientRect();
        return Math.abs((lead.left + lead.width / 2) - (tree.left + tree.width / 2));
      });
      expect(centered).toBeLessThanOrEqual(2);
    });

    test('zooming keeps the point under the pointer still, including when scrolled down', { tag: '@firefox' }, async ({ page }) => {
      test.skip(label !== 'desktop');
      const chain = depth => depth ? [{ name: `deep-${depth}`, role: 'worker', display_title: `Deep ${depth}`, live: true, state: 'working', children: chain(depth - 1) }] : [];
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ thread_id: 'a', lead_name: 'a', counts: { total: 9 }, session: { name: 'lead-a', role: 'lead', live: true, state: 'working', children: chain(8) }, asides: [] }], machines: [] } }));
      await openPage(page, context, '/app/agents?lead=a');
      const tree = page.locator('.agents-tree');
      await expect(page.locator('.agents-zoom')).toHaveText('100%');
      await tree.evaluate(n => { n.scrollTop = 200; });
      const rect = await tree.boundingBox(); const x = rect.x + rect.width / 2, y = rect.y + 150;
      const box = page.locator('[data-session="deep-5"]');
      const before = await box.boundingBox();
      await tree.dispatchEvent('wheel', { ctrlKey: true, deltaY: -40, clientX: x, clientY: y });
      const after = await box.boundingBox(); const ratio = after.width / before.width;
      expect(ratio).toBeGreaterThan(1.1);
      expect(Math.abs((after.y - y) - (before.y - y) * ratio)).toBeLessThanOrEqual(1.5);
      expect(Math.abs((after.x - x) - (before.x - x) * ratio)).toBeLessThanOrEqual(1.5);
    });

    test('tree viewport supports pan, zoom, refresh, selection and terminal', { tag: '@firefox' }, async ({ page }) => {
      test.skip(label !== 'desktop');
      const children = Array.from({ length: 12 }, (_, i) => ({ name: `worker-${i}`, role: 'worker', display_title: `Worker ${i}`, live: true, state: 'working', children: i < 2 ? [{ name: `nested-${i}`, role: 'worker', display_title: `Nested ${i}`, live: true, state: 'working', children: [] }] : [] }));
      const lead = id => ({ thread_id: id, lead_name: id, counts: { total: 15 }, session: { name: `lead-${id}`, role: 'lead', live: true, state: 'working', children }, asides: [] });
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [lead('a'), lead('b')], machines: [] } }));
      await page.route('**/api/sessions/*/pane?*', route => route.fulfill({ json: { pane: '' } }));
      await openPage(page, context, '/app/agents?lead=a');
      const tree = page.locator('.agents-tree'), zoom = page.locator('.agents-zoom');
      await expect(zoom).toHaveText('100%');
      const rect = await tree.boundingBox();
      const before = await tree.evaluate(n => n.scrollLeft);
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height - 10); await page.mouse.down(); await page.mouse.move(rect.x + rect.width / 2 - 80, rect.y + rect.height - 40); await page.mouse.up();
      expect(await tree.evaluate(n => n.scrollLeft)).toBeGreaterThan(before);
      const box = page.locator('[data-session="lead-a"]');
      await box.scrollIntoViewIfNeeded(); const b = await box.boundingBox();
      await page.mouse.move(b.x + 20, b.y + 20); await page.mouse.down(); await page.mouse.move(b.x - 40, b.y + 20); await page.mouse.up();
      await expect(page).not.toHaveURL(/agent=/); await expect(page.locator('.agents-side')).toContainText('Select an agent');
      await page.getByRole('button', { name: 'Zoom in' }).click(); await expect(zoom).toHaveText('125%');
      await page.getByRole('button', { name: 'Zoom out' }).click(); await expect(zoom).toHaveText('100%');
      for (let i = 0; i < 8; i++) await page.getByRole('button', { name: 'Zoom in' }).click(); await expect(zoom).toHaveText('200%');
      for (let i = 0; i < 15; i++) await page.getByRole('button', { name: 'Zoom out' }).click(); await expect(zoom).toHaveText('20%');
      await page.getByRole('button', { name: 'Full size' }).click();
      const width = await box.evaluate(n => n.getBoundingClientRect().width), dpr = await page.evaluate(() => devicePixelRatio);
      await tree.dispatchEvent('wheel', { ctrlKey: true, deltaY: -20, clientX: rect.x + 100, clientY: rect.y + 100 });
      expect(await box.evaluate(n => n.getBoundingClientRect().width)).toBeGreaterThan(width); expect(await page.evaluate(() => devicePixelRatio)).toBe(dpr);
      const state = await tree.evaluate(n => [n.scrollLeft, n.scrollTop]); const zoomText = await zoom.textContent();
      await triggerPolls(page); await expect(zoom).toHaveText(zoomText); const after = await tree.evaluate(n => [n.scrollLeft, n.scrollTop]); expect(Math.abs(after[0]-state[0])).toBeLessThanOrEqual(1); expect(Math.abs(after[1]-state[1])).toBeLessThanOrEqual(1);
      await page.getByRole('button', { name: 'Fit', exact: true }).click();
      const fits = await tree.evaluate(n => { const r=n.getBoundingClientRect(); return [...n.querySelectorAll('.agents-box')].every(b => { const x=b.getBoundingClientRect(); return x.left >= r.left-1 && x.right <= r.right+1 && x.top >= r.top-1 && x.bottom <= r.bottom+1; }); }); expect(fits).toBe(true);
      await page.getByRole('button', { name: 'Full size' }).click(); await expect(zoom).toHaveText('100%');
      await box.scrollIntoViewIfNeeded();
      const held = await box.boundingBox(); await page.mouse.move(held.x + 20, held.y + 20); await page.mouse.down(); await triggerPolls(page); await page.mouse.up(); await expect(page).toHaveURL(/agent=lead-a/);
      await expect(zoom).toHaveText('100%');
      await page.getByRole('button', { name: 'Open terminal' }).click();
      await expect(page.locator('#agents-terminal')).toBeVisible();
      // Dock height reaches the tree through a resize observer. Scroll and measure
      // together after layout so the check cannot use the undocked scroll limit.
      await expect.poll(() => tree.evaluate(node => {
        node.scrollTop = node.scrollHeight;
        const terminal = document.querySelector('#agents-terminal').getBoundingClientRect().top;
        const bottom = Math.max(...Array.from(node.querySelectorAll('.agents-box'), box => box.getBoundingClientRect().bottom));
        return bottom - terminal;
      })).toBeLessThanOrEqual(1);
      await page.locator('.agents-entry', { hasText: 'b' }).click(); await expect(zoom).toHaveText('100%');
    });

    async function setupPanTree(page) {
      const children = Array.from({ length: 12 }, (_, i) => ({ name: `worker-${i}`, role: 'worker', display_title: `Worker ${i}`, live: true, state: 'working', children: i < 2 ? [{ name: `nested-${i}`, role: 'worker', display_title: `Nested ${i}`, live: true, state: 'working', children: [] }] : [] }));
      const lead = id => ({ thread_id: id, lead_name: id, counts: { total: 15 }, session: { name: `lead-${id}`, role: 'lead', live: true, state: 'working', children }, asides: [] });
      const response = { leads: [lead('a'), lead('b')], machines: [] };
      await page.route('**/api/agents', route => route.fulfill({ json: response }));
      await openPage(page, context, '/app/agents?lead=a');
      await expect(page.locator('.agents-tree .agents-box')).toHaveCount(15);
      return response;
    }

    async function panTree(page) {
      const tree = page.locator('.agents-tree');
      const rect = await tree.boundingBox();
      await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height - 10);
      await page.mouse.down();
      await page.mouse.move(rect.x + rect.width / 2 - 80, rect.y + rect.height - 70);
      await page.mouse.up();
    }

    test('dragging empty tree space moves both scroll axes by the pointer distance', { tag: '@firefox' }, async ({ page }) => {
      test.skip(label !== 'desktop');
      await setupPanTree(page);
      for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
      const tree = page.locator('.agents-tree');
      await tree.evaluate(n => { n.scrollTop = 30; });
      const before = await tree.evaluate(n => ({ left: n.scrollLeft, top: n.scrollTop, remaining: n.scrollHeight - n.clientHeight - n.scrollTop }));
      expect(before.remaining).toBeGreaterThanOrEqual(60);
      await panTree(page);
      const after = await tree.evaluate(n => ({ left: n.scrollLeft, top: n.scrollTop }));
      expect(Math.abs(after.left - before.left - 80)).toBeLessThanOrEqual(2);
      expect(Math.abs(after.top - before.top - 60)).toBeLessThanOrEqual(2);
    });

    test('selecting a box after pan and zoom preserves the view', { tag: '@firefox' }, async ({ page }) => {
      test.skip(label !== 'desktop');
      await setupPanTree(page);
      await panTree(page);
      await page.getByRole('button', { name: 'Zoom in' }).click();
      const tree = page.locator('.agents-tree'), zoom = page.locator('.agents-zoom');
      const box = page.locator('[data-session="lead-a"]');
      await box.scrollIntoViewIfNeeded();
      const before = await tree.evaluate(n => [n.scrollLeft, n.scrollTop]);
      const zoomText = await zoom.textContent();
      await box.click();
      await expect(page).toHaveURL(/agent=lead-a/);
      await expect(zoom).toHaveText(zoomText);
      const after = await tree.evaluate(n => [n.scrollLeft, n.scrollTop]);
      expect(Math.abs(after[0] - before[0])).toBeLessThanOrEqual(1);
      expect(Math.abs(after[1] - before[1])).toBeLessThanOrEqual(1);
    });

    test('switching leads resets zoom and centres the new lead at the top', { tag: '@firefox' }, async ({ page }) => {
      test.skip(label !== 'desktop');
      await setupPanTree(page);
      await panTree(page);
      await page.getByRole('button', { name: 'Zoom in' }).click();
      await page.locator('.agents-entry', { hasText: 'b' }).click();
      await expect(page.locator('.agents-zoom')).toHaveText('100%');
      const position = await page.locator('.agents-tree').evaluate(n => {
        const tree = n.getBoundingClientRect(), box = n.querySelector('[data-session="lead-b"]').getBoundingClientRect();
        return { top: n.scrollTop, centre: Math.abs(box.left + box.width / 2 - tree.left - tree.width / 2) };
      });
      expect(position.top).toBe(0);
      expect(position.centre).toBeLessThanOrEqual(2);
    });

    test('release outside the tree allows polls and later selection', { tag: '@firefox' }, async ({ page }) => {
      test.skip(label !== 'desktop');
      const response = await setupPanTree(page);
      const tree = await page.locator('.agents-tree').boundingBox();
      const sidebar = await page.locator('.agents-sidebar').boundingBox();
      await page.mouse.move(tree.x + 10, tree.y + tree.height - 10);
      await page.mouse.down();
      await page.mouse.move(sidebar.x + 10, sidebar.y + sidebar.height - 10);
      await page.mouse.up();
      response.leads[0].session.display_title = 'Updated after poll';
      await triggerPolls(page);
      await expect(page.locator('[data-session="lead-a"]')).toContainText('Updated after poll');
      await page.locator('[data-session="lead-a"]').click();
      await expect(page).toHaveURL(/agent=lead-a/);
    });

    test('succession chain shows account positions and phone navigation', { tag: '@firefox' }, async ({ page }) => {
      const sessions = ['one', 'restart', 'three'].map((name, i) => ({ name, role: 'lead', display_title: `Lead ${i + 1}`, state: i === 2 ? 'working' : 'superseded', live: i === 2, account_name: ['First', 'Restart account', 'Switched account'][i], children: [] }));
      sessions[0].account_name = 'Renamed account';
      sessions[0].children.push({ name: 'old-worker', role: 'mapper', display_title: 'Old work', state: 'finished', children: [] });
      sessions[2].children.push({ name: 'sub', role: 'sub-lead', display_title: 'Sub-lead', state: 'working', children: ['worker1', 'worker2'].map(name => ({ name, role: 'worker', display_title: name, state: 'working', children: [] })) }, { name: 'reviewer', role: 'reviewer', display_title: 'Reviewer', state: 'working', children: [] });
      const succession = sessions.map((session, i) => ({ session, account_name: ['First', 'Restart account', 'Switched account'][i], superseded_at: i < 2 ? '2026-01-01T14:12:00Z' : null, edge_from_previous: i ? { from_account_name: 'Original', to_account_name: 'Original next', at: '2026-01-01T14:12:00Z' } : null }));
      const lead = { thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', counts: { total: 5, finished: 3, superseded: 2 }, session: sessions[2], succession, restart_eligible: true, asides: [{ name: 'aside', kind: 'aside', display_title: 'Side chat', state: 'working' }] };
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [lead], machines: [] } }));
      if (label === 'phone') await page.setViewportSize({ width: 390, height: 844 });
      await openPage(page, context, '/app/agents?lead=a');
      await expect(page.getByText('Side chat')).toBeVisible();
      lead.asides = [];
      await page.reload();
      if (label === 'desktop') await page.locator('.agents-finished-toggle').click();
      const current = page.locator('[data-session="three"]');
      await expect(current).not.toHaveClass(/selected/);
      expect(await current.evaluate(el => { const color = getComputedStyle(el).borderColor; el.style.borderColor = 'var(--accent-vis)'; const accent = getComputedStyle(el).borderColor; el.style.removeProperty('border-color'); return color === accent; })).toBe(true);
      if (label === 'desktop') {
        await expect(page.locator('.agents-zoom')).toHaveText('100%');
        expect(await page.locator('.agents-tree').evaluate(el => el.scrollLeft)).toBe(0);
        expect(await page.locator('.agents-tree').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        const tree = await page.locator('.agents-tree').boundingBox();
        for (const card of await page.locator('.agents-children .agents-box').all()) {
          const box = await card.boundingBox();
          expect(box.x).toBeGreaterThanOrEqual(tree.x - 1);
          expect(box.x + box.width).toBeLessThanOrEqual(tree.x + tree.width + 1);
          expect(box.y).toBeGreaterThanOrEqual(tree.y - 1);
          expect(box.y + box.height).toBeLessThanOrEqual(tree.y + tree.height + 1);
        }
        const cards = await page.locator('.agents-children .agents-box').all();
        for (let i = 0; i < cards.length; i++) for (let j = i + 1; j < cards.length; j++) {
          const a = await cards[i].boundingBox(), b = await cards[j].boundingBox();
          expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
        }
        for (const card of cards) expect(await card.evaluate(el => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.agents-box') === el; })).toBe(true);
      } else {
        const connector = await page.locator('.agents-succession-children').evaluate(el => { const pseudo = getComputedStyle(el, '::before'), rail = el.querySelector('.agents-children:not(.phone-hidden)').getBoundingClientRect(), rect = el.getBoundingClientRect(); return { bottom: rect.top + parseFloat(pseudo.height) + parseFloat(pseudo.borderTopWidth), top: rail.top }; });
        expect(Math.abs(connector.bottom - connector.top)).toBeLessThanOrEqual(1);
        const box = await page.locator('[data-session="reviewer"]').boundingBox();
        expect(box.y).toBeGreaterThanOrEqual(0);
        expect(box.y + box.height).toBeLessThanOrEqual(844);
        expect(box.x).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width).toBeLessThanOrEqual(390);
      }
      if (process.env.SUCCESSION_SCREENSHOTS && test.info().project.name === 'chromium') await page.screenshot({ path: `../docs/plans/lead-account-succession/reports/R4b-${label === 'desktop' ? 'desktop-standard' : 'phone'}.png` });
      await current.click();
      await expect(page.getByRole('button', { name: 'Restart lead' })).toBeVisible();
      await expect(page.locator('.agents-activity')).toContainText('You');
      await expect(page.locator('.agents-side .lead-badge')).toHaveText('Current');
      await expect(page.locator('.agents-side')).toContainText('Account: Switched account · took over from Original');
      await expect(page.locator('.agents-latest-row')).toContainText(['Took over from Lead 2 (Original)']);
      for (const card of await page.locator('.agents-succession > .agents-branch > .agents-box').all()) {
        const order = await card.locator(':scope > *').evaluateAll(nodes => nodes.map(n => n.className));
        expect(order.indexOf('agents-account')).toBeGreaterThan(order.indexOf('agents-box-title'));
        expect(order.indexOf('agents-account')).toBeLessThan(order.indexOf('agents-status'));
      }
      if (label === 'phone') await page.locator('.agents-side .agents-back').click();
      await expect(page.locator('.agents-succession > .agents-branch')).toHaveCount(3);
      await expect(page.locator('.agents-succession-link')).toHaveCount(2);
      await expect(page.locator('.agents-count')).toContainText('2 superseded');
      await expect(page.locator('.agents-succession-badge')).toHaveText(['Superseded', 'Superseded', 'Current']);
      if (label === 'phone') {
        await expect(page.locator('[data-session="restart"]')).toBeVisible();
        await expect(page.locator('[data-session="three"]')).toBeVisible();
        await expect(page.locator('.agents-succession-hint')).toContainText('2–3/3');
        await page.locator('.agents-succession-hint button').click();
        await expect(page.locator('[data-session="one"]')).toBeVisible();
        await page.locator('.agents-succession-hint button').click();
        await expect(page.locator('[data-session="three"]')).toBeVisible();
        await page.locator('.agents-succession').evaluate(row => { for (const [type, property, x] of [['touchstart', 'touches', 100], ['touchend', 'changedTouches', 280]]) { const event = new Event(type, { bubbles: true }); Object.defineProperty(event, property, { value: [{ clientX: x }] }); row.dispatchEvent(event); } });
        await expect(page.locator('[data-session="one"]')).toBeVisible();
      } else {
        await expect(page.locator('.agents-succession')).toContainText('Restart account');
        await expect(page.locator('.agents-succession')).toContainText('Switched account');
        await page.locator('[data-session="one"]').click();
        await expect(page.locator('.agents-side')).toContainText('Superseded');
        await expect(page.locator('.agents-side')).toContainText('Account: First');
      }
    });

    test('dense succession children do not overlap or obstruct connectors', { tag: '@firefox' }, async ({ page }) => {
      if (label !== 'desktop') test.skip();
      const child = (name, role, children = [], state = 'working') => ({ name, role, display_title: name, state, children });
      const sessions = [child('lead1', 'lead', [child('old1', 'mapper', [], 'finished'), child('old2', 'reviewer', [], 'finished')], 'superseded'), child('lead2', 'lead', [child('sub2', 'sub-lead', [child('w21', 'worker'), child('w22', 'worker')])], 'superseded'), child('lead3', 'lead', [child('sub3', 'sub-lead', [child('w31', 'worker'), child('w32', 'worker')]), child('rev3', 'reviewer')])];
      const lead = { thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', counts: { total: 11, finished: 2, superseded: 2 }, session: sessions[2], succession: sessions.map((session, i) => ({ session, account_name: `Account ${i}`, superseded_at: i < 2 ? '2026-01-01T14:12:00Z' : null })) };
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [lead], machines: [] } }));
      await openPage(page, context, '/app/agents?lead=a');
      await page.locator('.agents-finished-toggle').click();
      const boxes = page.locator('.agents-succession .agents-children .agents-box');
      await expect(boxes).toHaveCount(9);
      // Measure one render so a live update cannot detach a box between browser actions.
      const layout = await boxes.evaluateAll(cards => {
        const obstructed = [], overlapping = [], crossing = [];
        for (const [index, card] of cards.entries()) {
          card.scrollIntoView({ behavior: 'instant', block: 'nearest', inline: 'nearest' });
          const r = card.getBoundingClientRect();
          const target = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          if (target?.closest('.agents-box') !== card) {
            obstructed.push({ card: card.dataset.session, hit: target?.outerHTML.slice(0, 150) || null });
          }
          for (const other of cards.slice(index + 1)) {
            const b = other.getBoundingClientRect();
            if (r.right > b.left && b.right > r.left && r.bottom > b.top && b.bottom > r.top) {
              overlapping.push([card.dataset.session, other.dataset.session]);
            }
          }
          const row = card.closest('.agents-succession');
          for (const el of row.querySelectorAll('.agents-children, .agents-children > .agents-branch')) {
            const endpointBranch = el.matches('.agents-children') ? el.parentElement : el;
            const endpoint = endpointBranch.querySelector(':scope > .agents-box');
            if (endpoint === card) continue;
            for (const pseudo of ['::before', '::after']) {
              const style = getComputedStyle(el, pseudo);
              if (style.display === 'none' || style.content === 'none') continue;
              const base = el.getBoundingClientRect();
              const x = base.left + (parseFloat(style.left) || 0), y = base.top + (parseFloat(style.top) || 0);
              const width = parseFloat(style.width) || 0, height = parseFloat(style.height) || 0;
              const segments = [];
              if (parseFloat(style.borderLeftWidth)) segments.push([x, y, x, y + height]);
              if (parseFloat(style.borderRightWidth)) segments.push([x + width, y, x + width, y + height]);
              if (parseFloat(style.borderTopWidth)) segments.push([x, y, x + width, y]);
              if (parseFloat(style.borderBottomWidth)) segments.push([x, y + height, x + width, y + height]);
              for (const [x1, y1, x2, y2] of segments) {
                if (Math.max(x1, x2) > r.left && Math.min(x1, x2) < r.right && Math.max(y1, y2) > r.top && Math.min(y1, y2) < r.bottom) {
                  crossing.push({ card: card.dataset.session, connector: endpoint.dataset.session, pseudo });
                }
              }
            }
          }
        }
        return { count: cards.length, obstructed, overlapping, crossing };
      });
      expect(layout).toEqual({ count: 9, obstructed: [], overlapping: [], crossing: [] });
      if (process.env.SUCCESSION_SCREENSHOTS && test.info().project.name === 'chromium') {
        await page.getByRole('button', { name: 'Fit', exact: true }).click();
        await page.locator('.agents-tree').evaluate(tree => {
          const firstLead = tree.querySelector('.agents-succession .agents-box');
          tree.scrollTop += firstLead.getBoundingClientRect().top - tree.getBoundingClientRect().top - 10;
        });
        await page.screenshot({ path: '../docs/plans/lead-account-succession/reports/R4b-desktop-dense.png' });
      }
    });

    async function showTree(page, children, selectedName) {
      const lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children };
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', counts: { total: children.length + 1 }, session: lead, asides: [] }], machines: [] } }));
      await openPage(page, context, `/app/agents?lead=a${selectedName ? `&agent=${selectedName}` : ''}`);
      // Finished agents start folded out of the tree; these layout checks want every box.
      if (children.some(c => c.state === 'finished' && c.name !== selectedName)) await page.locator('.agents-finished-toggle').click();
      await expect(page.locator('.agents-tree .agents-box')).toHaveCount(children.length + 1);
    }

    // The horizontal connector each child draws, as page x-ranges, plus each child box's centre.
    function connectors(page) {
      return page.evaluate(() => {
        const list = document.querySelector('.agents-tree .agents-sizer > .agents-branch > .agents-children');
        const branches = [...list.children];
        const centre = r => r.left + r.width / 2;
        return {
          listBorder: getComputedStyle(list).borderTopStyle,
          stub: centre(document.querySelector('.agents-tree .agents-sizer > .agents-branch > .agents-box').getBoundingClientRect()),
          centres: branches.map(b => centre(b.querySelector('.agents-box').getBoundingClientRect())),
          bars: branches.map(b => {
            const s = getComputedStyle(b, '::after'); const r = b.getBoundingClientRect();
            return s.display === 'none' || s.content === 'none' ? null : [r.left + parseFloat(s.left), r.right - parseFloat(s.right)];
          }),
        };
      });
    }

    test('one child hangs from a single straight line', async ({ page }) => {
      test.skip(label !== 'desktop');
      await showTree(page, [{ name: 'wc-a-worker', role: 'worker', display_title: 'Only child', live: true, state: 'working', children: [] }]);
      const c = await connectors(page);
      expect(c.listBorder).toBe('none');
      expect(c.bars).toEqual([null]);
      expect(Math.abs(c.centres[0] - c.stub)).toBeLessThanOrEqual(1);
    });

    test('several children share a bar from the first centre to the last', async ({ page }) => {
      test.skip(label !== 'desktop');
      const kids = [0, 1, 2].map(i => ({ name: `wc-a-worker-${i}`, role: 'worker', display_title: `Worker ${i}`, live: true, state: 'working', children: [] }));
      await showTree(page, kids);
      const c = await connectors(page);
      expect(c.listBorder).toBe('none');
      expect(c.bars.every(Boolean)).toBe(true);
      const left = Math.min(...c.bars.map(b => b[0])); const right = Math.max(...c.bars.map(b => b[1]));
      expect(Math.abs(left - c.centres[0])).toBeLessThanOrEqual(1);
      expect(Math.abs(right - c.centres[2])).toBeLessThanOrEqual(1);
      for (let i = 1; i < c.bars.length; i++) expect(c.bars[i][0]).toBeLessThanOrEqual(c.bars[i - 1][1] + 1);
    });

    test('a long box title is clamped to three lines; the side panel shows it whole with the report', async ({ page }) => {
      const long = Array.from({ length: 40 }, (_, i) => `Finding ${i}: something the reviewer said at length.`).join(' ');
      await showTree(page, [{ name: 'wc-a-reviewer', role: 'reviewer', display_title: long, result_summary: 'VERDICT: PASS\nAll checks ran.', live: false, state: 'finished', children: [] }]);
      const title = page.locator('[data-session="wc-a-reviewer"] .agents-box-title');
      const size = await title.evaluate(node => ({ height: node.clientHeight, full: node.scrollHeight, line: parseFloat(getComputedStyle(node).lineHeight) }));
      expect(size.height).toBeLessThanOrEqual(size.line * 3 + 2);
      expect(size.height).toBeGreaterThan(size.line * 2);
      expect(size.full).toBeGreaterThan(size.height);
      await page.locator('[data-session="wc-a-reviewer"]').click();
      await expect(page.locator('.agents-side h2')).toHaveText(long);
      await expect(page.locator('.agents-report-head')).toHaveText('Report');
      await expect(page.locator('.agents-report')).toHaveText('VERDICT: PASS\nAll checks ran.', { useInnerText: true });
    });

    test('an agent report renders its Markdown, with file links as text', { tag: '@firefox' }, async ({ page }) => {
      const report = ['VERDICT: FAIL', '', 'GAP: `--abort` loses **staged** edits. [Snapshot](machine/lib/base-switch.js#L117) · [Run](https://example.com/run) · [Plan](docs/plans/demo/PLAN.md) · [Readme](README.md:5) · [Windows](C:/repo/md.js:85)', '', '- one', '- two', '', '```', 'x'.repeat(400), '```'].join('\n');
      await showTree(page, [{ name: 'wc-a-verifier', role: 'verifier', display_title: 'Check', result_summary: report, live: false, state: 'finished', children: [] }]);
      await page.locator('[data-session="wc-a-verifier"]').click();
      const body = page.locator('.agents-report');
      await expect(body.locator('p code')).toHaveText(['--abort', 'machine/lib/base-switch.js#L117', 'README.md:5', 'C:/repo/md.js:85']);
      await expect(body.locator('strong')).toHaveText('staged');
      await expect(body.locator('li')).toHaveText(['one', 'two']);
      await expect(body.locator('a')).toHaveText(['Run', 'Plan']);
      await expect(body.locator('a').first()).toHaveAttribute('href', 'https://example.com/run');
      await expect(body.locator('a').last()).toHaveAttribute('href', /^\/wheelchair\/app\/doc\?owner=a&path=/);
      await expect(body).toContainText('Snapshot machine/lib/base-switch.js#L117');
      if (label === 'phone') expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    });

    test('finished agents start folded out of the tree and come back on request', { tag: '@firefox' }, async ({ page }) => {
      const done = (name, children = []) => ({ name, role: 'worker', display_title: name, live: false, state: 'finished', children });
      const running = { name: 'wc-a-running', role: 'worker', display_title: 'Still going', live: true, state: 'working', children: [] };
      const lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [done('wc-a-sublead', [running, done('wc-a-old-worker')]), done('wc-a-reviewer'), ...Array.from({ length: 8 }, (_, i) => done(`wc-a-done-${i}`))] };
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', counts: { total: 5 }, session: lead, asides: [], question_paths: [['wc-a-old-worker', 'wc-a-sublead', 'wc-a-lead']] }], machines: [] } }));
      await openPage(page, context, '/app/agents?lead=a');
      const boxes = page.locator('.agents-tree [data-session]');
      // The finished sub-lead stays because a running worker is under it.
      await expect(boxes).toHaveCount(3);
      await expect(page.locator('[data-session="wc-a-reviewer"]')).toHaveCount(0);
      await expect(page.locator('[data-session="wc-a-old-worker"]')).toHaveCount(0);
      // The only question came from a hidden agent and was passed on; neither its path nor the legend shows.
      await expect(page.locator('.agents-path-legend')).toHaveCount(0);
      await page.getByRole('button', { name: 'Show 10 finished agents' }).focus();
      await page.keyboard.press('Enter'); // the 10 finished workers under the lead stack into one deck: lead, deck, running, old worker
      await expect(boxes).toHaveCount(4);
      await expect(page.getByRole('button', { name: 'Hide finished agents' })).toBeFocused();
      await expect(page.locator('.agents-path-legend')).toHaveCount(1);
      if (label === 'desktop') {
        const inside = await page.evaluate(() => { const t = document.querySelector('.agents-tree').getBoundingClientRect(), b = document.querySelector('[data-session="wc-a-lead"]').getBoundingClientRect(); return b.left >= t.left - 1 && b.right <= t.right + 1; });
        expect(inside).toBe(true);
      }
      await triggerPolls(page); // a poll redraw keeps the choice and the focus
      await expect(boxes).toHaveCount(4);
      await expect(page.getByRole('button', { name: 'Hide finished agents' })).toBeFocused();
      await page.getByRole('button', { name: 'Hide finished agents' }).click();
      await expect(boxes).toHaveCount(3);
    });

    test('phone agent selection shows only details and returns to the tree', async ({ page }) => {
      test.skip(label !== 'phone');
      await page.setViewportSize({ width: 390, height: 844 });
      const child = { name: 'wc-a-child', role: 'worker', display_title: 'Build the feature', live: true, state: 'working', children: [] };
      const lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [child] };
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', counts: { total: 2 }, session: lead, asides: [] }], machines: [] } }));
      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-child');
      await expect(page.locator('.agents-main')).toBeHidden();
      await expect(page.locator('.agents-sidebar')).toBeHidden();
      await expect(page.locator('.agents-side')).toBeVisible();
      await page.getByRole('button', { name: '‹ Alpha' }).click();
      await expect(page.locator('.agents-main')).toBeVisible();
      await expect(page.locator('.agents-toolbar')).toBeHidden();
      await expect(page.locator('.agents-children')).toHaveCSS('display', 'block');
      await expect(page.locator('.agents-side')).toBeHidden();
    });

    test('agent tree keeps selection and shows agent details', { tag: '@firefox' }, async ({ page }) => {
      const waiting = { name: 'wc-a-mapper', role: 'mapper', display_title: 'Map the code', live: true, state: 'waiting', waiting_on: { label: 'Waiting on the lead' }, children: [] };
      const child = { name: 'wc-a-reviewer', role: 'reviewer', display_title: 'Review the plan', live: true, state: 'working', model: 'model-a', effort: 'high', turn_started_at: new Date(Date.now() - 4 * 60000).toISOString(), has_brief: true, children: [waiting] };
      const done = { name: 'wc-a-worker', role: 'worker', display_title: 'Finished work', live: false, state: 'finished', created_at: '2026-01-01T00:00:00Z', ended_at: '2026-01-01T00:22:00Z', children: [] };
      const lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'needs-you', model: 'model-a', children: [child, done] };
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', machine: 'hub', counts: { total: 4, working: 1, waiting: 2, finished: 1 }, session: lead, asides: [] }, { thread_id: 'b', thread_title: 'Done thread', lead_name: 'Beta', project: 'project-b', stage: 'done', finished: true, finished_at: new Date().toISOString(), counts: { total: 1 }, session: done }], machines: [{ machine: 'node-3', reachable: false }] } }));
      const keys = await mockManagedTyping(page, 'wc-a-reviewer', 'Agent terminal ready');
      await page.route('**/api/sessions/*/brief', route => route.fulfill({ json: { brief: '<b>Plain brief</b>' } }));
      await openPage(page, context, '/app/agents#lead-a');
      await expect(page).toHaveURL(/agents\?lead=a/);
      await expect(page.locator('#unreachable')).toContainText('node-3 unreachable');
      await expect(page.locator('.agents-sidebar')).toContainText('project-a');
      await expect(page.locator('.agents-sidebar .agents-entry .agents-muted')).toHaveText('Building · 3/4 agents');
      await expect(page.locator('.agents-sidebar')).not.toContainText('Finished today');
      await expect(page.locator('.agents-sidebar')).not.toContainText('project-b');
      await expect(page.locator('.agents-finished')).toHaveCount(0);
      await expect(page.locator('[data-session="wc-a-worker"]')).toHaveCount(0);
      await page.getByRole('button', { name: 'Show 1 finished agent' }).click();
      await expect(page.locator('[data-session="wc-a-worker"]')).toHaveCSS('border-top-style', 'dashed');
      await expect(page.locator('[data-session="wc-a-mapper"]')).toContainText('Waiting on the lead');
      await expect(page.locator('.agents-box', { hasText: 'Needs you' })).toHaveCount(1);
      await expect(page.locator('body')).not.toContainText('tmux');
      await page.locator('[data-session="wc-a-reviewer"]').click();
      await page.getByRole('button', { name: 'Read its brief' }).click();
      await expect(page.locator('#brief-text')).toHaveText('<b>Plain brief</b>');
      await triggerPolls(page);
      await expect(page.locator('#brief-dialog')).toBeVisible();
      await page.getByRole('button', { name: 'Close', exact: true }).last().click();
      await expect(page.locator('.agents-side')).toContainText('Review the plan');
      await expect(page.locator('.agents-side')).toContainText('model-a · high');
      await expect(page.locator('.agents-side')).toContainText(/Working for \d+m/);
      await triggerPolls(page); // one poll redraw keeps the selected agent
      await expect(page).toHaveURL(/agent=wc-a-reviewer/);
      await expect(page.locator('.agents-side')).toContainText('Review the plan');
      await page.getByRole('button', { name: 'Open terminal' }).click();
      await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
      await page.evaluate(() => window.agentsTermView._onDataForTest('x'));
      await page.mouse.wheel(0, -100);
      expect(keys).toHaveLength(0);
      await page.getByRole('button', { name: 'View only' }).click();
      await expect(page.getByRole('button', { name: 'Typing' })).toBeVisible();
      await page.evaluate(() => window.agentsTermView._onDataForTest('x'));
      await expect.poll(() => keys.filter(key => key.op === 'batch').length).toBe(1);
      expect(keys.find(key => key.op === 'batch').entries).toEqual([{ text: 'x' }]);
      await triggerPolls(page); // a redraw keeps the open terminal, still in Typing
      await expect(page.locator('#agents-terminal')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Typing' })).toBeVisible();
      if (label === 'desktop') {
        await page.locator('[data-session="wc-a-lead"]').click();
        await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
        await page.locator('[data-session="wc-a-worker"]').click();
        await expect(page.locator('#agents-terminal')).toBeHidden();
        await expect(page.locator('.agents-side')).toContainText('Ran 22m');
        await page.locator('[data-session="wc-a-reviewer"]').click();
        await page.getByRole('button', { name: 'Open terminal' }).click();
      }
      await page.locator('#agents-close').click();
      await page.getByRole('button', { name: 'Open terminal' }).click();
      await expect(page.getByRole('button', { name: 'View only' })).toBeVisible();
      const popup = page.waitForEvent('popup');
      await page.getByRole('button', { name: 'Pop out' }).click();
      expect((await popup).url()).toContain('terminal?name=wc-a-reviewer');
      if (label === 'phone') { await page.getByRole('button', { name: '‹ Alpha' }).click(); await expect(page.locator('.agents-tree')).toBeVisible(); await page.getByRole('button', { name: '‹ Leads' }).click(); await expect(page.locator('.agents-sidebar')).toBeVisible(); }
      await noSideScroll(page);
    });

    test('activity, memory and question paths render from the agents API', async ({ page }) => {
      const since = new Date(Date.now() - 10000).toISOString();
      const worker = { name: 'worker', role: 'worker', live: true, state: 'working', children: [], context: { percent: 75 }, activity: { counts: { files: 10, shell: 5, web: 5 }, trail: ['files','shell'], current: { kind: 'web', label: 'Running tests', since }, latest: Array.from({ length: 5 }, (_, i) => ({ label: `Step ${i}`, at: since, state: 'running' })) } };
      const middle = { name: 'middle', role: 'sub-lead', children: [worker] };
      const other = { name: 'other', role: 'worker', children: [{ name: 'other-child', role: 'worker', children: [] }] };
      const lead = { name: 'lead', role: 'lead', children: [middle, other] };
      const payload = { leads: [{ thread_id: 'a', lead_name: 'Alpha', session: lead, question_paths: [['worker','lead']] }], machines: [] };
      await page.route('**/api/agents', route => route.fulfill({ json: payload }));
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await openPage(page, context, '/app/agents?lead=a&agent=worker');
      await expect(page.locator('.activity-line')).toHaveCount(6);
      await expect(page.locator('.activity-line[data-kind="files"]')).toHaveAttribute('stroke-width','6');
      await expect(page.locator('.activity-line[data-kind="shell"]')).toHaveAttribute('stroke-width','3.5');
      await expect(page.locator('.activity-count')).toHaveCount(3);
      await expect(page.locator('.activity-trail')).toHaveCount(1);
      await expect(page.locator('.activity-label').first()).toHaveText('Sub-lead');
      const bounds = await page.locator('.agents-activity svg').evaluate(map => [...map.querySelectorAll('text')].every(n => { const b = n.getBBox(), v = map.viewBox.baseVal; return b.x >= v.x && b.y >= v.y && b.x + b.width <= v.x + v.width && b.y + b.height <= v.y + v.height; }));
      expect(bounds).toBe(true);
      await expect(page.locator('.activity-ring-group title')).toHaveText('Memory 75% full');
      await expect(page.locator('.agents-insight')).toHaveCount(0);
      await expect(page.locator('.agents-latest-row')).toHaveCount(4);
      await expect(page.locator('.latest-running').first()).toHaveText('●');
      await expect(page.locator('.agents-latest-row time').first()).toHaveText(/^\d{2}:\d{2}$/);
      await expect(page.locator('.activity-ring-group > .activity-ring-base')).toHaveCount(1);
      if (process.env.AGENTS_SHOTS && test.info().project.name === 'chromium') { await page.setViewportSize(label === 'phone' ? { width: 390, height: 844 } : { width: 1280, height: 800 }); await page.screenshot({ path: `${process.env.AGENTS_SHOTS}/${label}.png` }); }
      if (label === 'phone') await page.getByRole('button', { name: '‹ Alpha' }).click();
      await expect(page.locator('.agents-path-overlay path')).toHaveCount(2);
      await expect(page.locator('[data-session="middle"]')).not.toHaveClass(/question-path/);
      await expect(page.locator('[data-session="worker"]')).toHaveClass(/question-path/);
      await expect(page.locator('[data-session="lead"]')).toHaveClass(/question-path/);
      const stroke = await page.locator('.agents-path-overlay path').first().evaluate(n => [getComputedStyle(n).stroke, getComputedStyle(n).getPropertyValue('--warn').trim()]);
      expect(stroke[0]).toBe(await page.evaluate(color => { const e = document.createElement('div'); e.style.color = color; document.body.append(e); const c = getComputedStyle(e).color; e.remove(); return c; }, stroke[1]));
      if (label === 'phone') {
        for (const name of ['worker', 'middle']) {
          const list = page.locator(`[data-session="${name}"]`).locator('..').locator('..');
          await expect(list).toHaveClass(/question-path-line/);
          const colors = await list.evaluate(n => { const probe = document.createElement('span'); probe.style.color = 'var(--warn)'; n.append(probe); const values = [getComputedStyle(n).borderLeftColor, getComputedStyle(probe).color]; probe.remove(); return values; });
          expect(colors[0]).toBe(colors[1]);
        }
        await expect(page.locator('[data-session="other-child"]').locator('..').locator('..')).not.toHaveClass(/question-path-line/);
        await expect(page.locator('.agents-path-overlay')).toBeHidden();
        if (process.env.AGENTS_SHOTS && test.info().project.name === 'chromium') await page.screenshot({ path: `${process.env.AGENTS_SHOTS}/phone-tree.png` });
      }
      await expect(page.locator('.agents-path-legend')).toBeVisible();
      if (label === 'phone') await page.locator('[data-session="worker"]').click();
      await expect(page.locator('.activity-flow')).toHaveCSS('animation-name','none');
      const before = await page.locator('.activity-now').textContent();
      await expect.poll(() => page.locator('.activity-now').textContent()).not.toBe(before);
    });

    for (const relayed of [false, true]) {
      test(`real agents payload renders ${relayed ? 'relayed' : 'direct'} question trail`, async ({ page }) => {
        test.skip(label !== 'desktop');
        const at = '2026-01-01T06:23:00';
        const sessions = [
          { name: 'lead', role: 'lead', live: true },
          { name: 'sub', role: 'sub-lead', started_by: 'lead', live: true },
          { name: 'worker', role: 'worker', started_by: 'sub', live: true },
        ];
        const cards = [{ kind: 'message', id: 'ask', session: 'worker', to: relayed ? 'sub' : 'lead', asks: true, text: 'Question?', at }];
        if (relayed) cards.push({ kind: 'message', id: 'relay', session: 'sub', to: 'lead', asks: true, passes_on: 'ask', text: 'Needs a decision', at });
        cards.push({ kind: 'question', id: 'card', session: 'lead', passes_on: relayed ? 'relay' : 'ask', question: 'Choose?', at });
        const leads = buildAgents([{ id: 'a', title: 'Thread', lead_name: 'Beta', sessions, cards }]);
        await page.route('**/api/agents', route => route.fulfill({ json: { leads, machines: [] } }));
        await openPage(page, context, '/app/agents?lead=a&agent=worker');
        await expect(page.locator('[data-session="worker"]')).toHaveClass(/question-path/);
        await expect(page.locator('[data-session="lead"]')).toHaveClass(/question-path/);
        await expect(page.locator('.agents-path-legend')).toBeVisible();
        const lines = [`Asked ${relayed ? 'the sub-lead' : 'Beta'} at 06:23`];
        if (relayed) lines.push('The sub-lead passed it to Beta: Needs a decision');
        lines.push('Beta is asking you in the thread');
        await expect(page.locator('.agents-question strong, .agents-question span')).toHaveText(lines);
        await expect(page.getByRole('link', { name: 'Go to the question' })).toHaveAttribute('href', '/wheelchair/app/thread?id=a#card-card');
      });
    }

    test('activity handles timing, memory and waiting variations', async ({ page }) => {
      test.skip(label !== 'desktop');
      const worker = { name: 'worker', role: 'worker', children: [], activity: {}, context: null };
      const middle = { name: 'middle', role: 'sub-lead', children: [worker] };
      const lead = { name: 'lead', role: 'lead', children: [middle] };
      const record = { thread_id: 'a', lead_name: 'Beta', session: lead };
      await page.route('**/api/agents', route => route.fulfill({ json: { leads: [record], machines: [] } }));
      const load = () => openPage(page, context, '/app/agents?lead=a&agent=worker');
      await load();
      await expect(page.locator('.agents-insight')).toHaveCount(0);
      await expect(page.locator('.activity-ring')).toHaveCount(0);
      await expect(page.locator('.agents-activity title')).toHaveCount(0);
      await expect(page.locator('.agents-latest')).toContainText('Nothing yet.');
      await expect(page.locator('.agents-path-legend')).toHaveCount(0);
      worker.activity = { current: { kind: 'files', label: 'Reading files', since: new Date(Date.now()-45000).toISOString() }, latest: [{ label: 'Done', at: new Date().toISOString(), state: 'done' }, { label: 'Failed', at: new Date().toISOString(), state: 'failed' }] };
      worker.context = { percent: 50 }; await load();
      await expect(page.locator('.agents-insight')).toHaveCount(0);
      await expect(page.locator('.activity-ring-group title')).toHaveText('Memory 50% full');
      await expect(page.locator('.latest-done')).toHaveText('✓'); await expect(page.locator('.latest-failed')).toHaveText('✕');
      worker.context.percent = 95; await load();
      await expect(page.locator('.activity-ring-group title')).toHaveText('Memory 95% full');
      await openPage(page, context, '/app/agents?lead=a&agent=lead');
      await expect(page.locator('.activity-label').first()).toHaveText('You');
      record.question_paths = [['worker','missing']]; await load();
      await expect(page.locator('.agents-path-overlay path')).toHaveCount(0);
      worker.question = { asked_at: new Date().toISOString(), to: 'middle', trail: [{ who: 'worker', text: 'Question' }, { who: 'middle', text: 'Needs a decision' }], card_id: 'card1' }; await load();
      await expect(page.locator('.agents-question')).toContainText('Asked the sub-lead at');
      await expect(page.locator('.agents-question')).toContainText('The sub-lead passed it to Beta: Needs a decision');
      await expect(page.getByRole('link', { name: 'Go to the question' })).toHaveAttribute('href','/wheelchair/app/thread?id=a#card-card1');
    });

    test('live restart button appears only for eligible root leads including getting-ready leads', async ({ page }) => {
      const worker = { name: 'wc-live-worker', role: 'worker', display_title: 'Build it', live: true, state: 'working', children: [] };
      const internal = { kind: 'internal', key: 'int-1', title: 'Helper', status: 'working' };
      const liveLead = { name: 'wc-live-lead', role: 'lead', display_title: 'Live work', live: true, state: 'working', children: [worker, internal] };
      const startingLead = { name: 'wc-starting-lead', role: 'lead', display_title: 'Getting ready', live: true, status: 'starting', state: 'not-started', children: [] };
      const waitingLead = { name: 'wc-waiting-lead', role: 'lead', display_title: 'Waiting slot', live: true, status: 'waiting', state: 'not-started', children: [] };
      const assistantLead = { name: 'wc-asst-lead', role: 'lead', display_title: 'Assistant', live: true, state: 'idle', children: [] };
      const archivedLead = { name: 'wc-arch-lead', role: 'lead', display_title: 'Archived', live: false, state: 'finished', children: [] };
      const frozenLead = { name: 'wc-frozen-lead', role: 'lead', display_title: 'Frozen', live: true, state: 'idle', children: [] };
      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [
            { thread_id: 'live-ready', thread_title: 'Live work', lead_name: 'Alpha', project: 'proj', stage: 'building', restart_eligible: true, counts: { total: 3 }, session: liveLead, asides: [] },
            { thread_id: 'getting-ready', thread_title: 'Getting ready', lead_name: 'Beta', project: 'proj', stage: 'idea', restart_eligible: true, counts: { total: 1 }, session: startingLead, asides: [] },
            { thread_id: 'waiting-slot', thread_title: 'Waiting slot', lead_name: 'Gamma', project: 'proj', stage: 'idea', restart_eligible: false, counts: { total: 1 }, session: waitingLead, asides: [] },
            { thread_id: 'assistant-conv', thread_title: 'Assistant', lead_name: 'Assistant', project: '', stage: 'idea', restart_eligible: false, counts: { total: 1 }, session: assistantLead, asides: [] },
            { thread_id: 'frozen-thread', thread_title: 'Frozen', lead_name: 'Delta', project: 'proj', stage: 'idea', restart_eligible: false, counts: { total: 1 }, session: frozenLead, asides: [] },
            { thread_id: 'archived-pkg', thread_title: 'Archived', lead_name: 'Epsilon', project: 'proj', archived: true, restart_eligible: false, package_items: [], counts: { total: 1 }, session: archivedLead, asides: [] },
          ],
          machines: [],
        },
      }));

      await openPage(page, context, '/app/agents?lead=live-ready&agent=wc-live-lead');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toBeVisible();
      await openPage(page, context, '/app/agents?lead=live-ready&agent=wc-live-worker');
      await expect(page.locator('#agents-side')).toContainText('Build it');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toHaveCount(0);
      await openPage(page, context, '/app/agents?lead=live-ready&internal=int-1');
      await expect(page.locator('#agents-side')).toContainText('Helper');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toHaveCount(0);
      await openPage(page, context, '/app/agents?lead=getting-ready&agent=wc-starting-lead');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toBeVisible();
      await openPage(page, context, '/app/agents?lead=waiting-slot&agent=wc-waiting-lead');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toHaveCount(0);
      await openPage(page, context, '/app/agents?lead=assistant-conv&agent=wc-asst-lead');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toHaveCount(0);
      await openPage(page, context, '/app/agents?lead=frozen-thread&agent=wc-frozen-lead');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toHaveCount(0);
      await openPage(page, context, '/app/agents?lead=archived-pkg&agent=wc-arch-lead');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toHaveCount(0);
    });

    test('live restart confirms before posting, cancels cleanly, and prevents repeat submission', async ({ page }) => {
      let currentLead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', model: 'model-a', children: [] };
      let restartOutcome = null;
      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', restart_eligible: true, restart: restartOutcome, counts: { total: 1 }, session: currentLead, asides: [] }],
          machines: [],
        },
      }));
      const posts = [];
      let releasePost;
      const postGate = new Promise(resolve => { releasePost = resolve; });
      await page.route('**/api/threads/a/restart', async route => {
        const body = route.request().postDataJSON();
        posts.push(body);
        await postGate;
        currentLead = { name: 'wc-a-lead-2', role: 'lead', display_title: 'A thread', live: true, state: 'idle', model: 'model-b', effort: 'medium', account_name: 'acct-2', children: [] };
        restartOutcome = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'succeeded', replacement: 'wc-a-lead-2' };
        await route.fulfill({ status: 201, json: restartOutcome });
      });

      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      const confirm = page.locator('.agents-restart-confirm');
      await expect(confirm).toBeVisible();
      await expect(confirm).toContainText('ends the current turn');
      await confirm.getByRole('button', { name: 'Cancel' }).click();
      await expect(confirm).toHaveCount(0);
      expect(posts).toHaveLength(0);

      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect.poll(() => posts.length).toBe(1);
      expect(posts[0].expected_lead).toBe('wc-a-lead');
      expect(typeof posts[0].attempt_id).toBe('string');
      expect(posts[0].attempt_id.length).toBeGreaterThan(0);

      const busyBtn = page.locator('#agents-side').getByRole('button', { name: 'Restarting…' });
      await expect(busyBtn).toBeDisabled();
      await expect(page.locator('.agents-restart-status')).toHaveText('Restarting lead…');
      await busyBtn.click({ force: true });
      expect(posts).toHaveLength(1);

      releasePost();
      await expect(page).toHaveURL(/agent=wc-a-lead-2/);
      await expect(page.locator('#agents-side')).toContainText('model-b · medium');
      await expect(page.locator('#agents-side')).toContainText('Account: acct-2');
      await noSideScroll(page);
    });

    test('live restart selects waiting replacement after pending poll and retries lost POST by same attempt', async ({ page }) => {
      let currentLead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [] };
      let restartOutcome = null;
      let agentPolls = 0;
      await page.route('**/api/agents', route => {
        agentPolls++;
        if (restartOutcome?.state === 'pending' && !restartOutcome.replacement && agentPolls >= 2) {
          currentLead = { name: 'wc-a-lead-2', role: 'lead', display_title: 'A thread', live: true, state: 'waiting', waiting_on: { label: 'Waiting for account slot' }, children: [] };
          restartOutcome = { attempt_id: restartOutcome.attempt_id, expected_lead: 'wc-a-lead', state: 'pending', replacement: 'wc-a-lead-2' };
        } else if (restartOutcome?.state === 'pending' && agentPolls >= 4) {
          currentLead = { name: 'wc-a-lead-2', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [] };
          restartOutcome = { attempt_id: restartOutcome.attempt_id, expected_lead: 'wc-a-lead', state: 'succeeded', replacement: 'wc-a-lead-2' };
        }
        return route.fulfill({
          json: {
            leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', restart_eligible: true, restart: restartOutcome, counts: { total: 1 }, session: currentLead, asides: [] }],
            machines: [],
          },
        });
      });
      await page.route('**/api/threads/a/restart', async route => {
        const body = route.request().postDataJSON();
        restartOutcome = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'pending' };
        await route.fulfill({ status: 202, json: restartOutcome });
      });

      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-status')).toHaveText('Restarting lead…');
      await expect(page).toHaveURL(/agent=wc-a-lead-2/, { timeout: 15000 });
      await expect(page.locator('#agents-side')).toContainText('Waiting for account slot');
      await expect(page.locator('#agents-side')).toContainText('Working', { timeout: 15000 });

      // Lost POST responses: poll first (ignore mismatched attempt), wait a poll delay before retrying with exact same attempt_id and expected_lead.
      await page.unroute('**/api/agents');
      await page.unroute('**/api/threads/a/restart');
      let lead2 = { name: 'wc-b-lead', role: 'lead', display_title: 'B thread', live: true, state: 'working', children: [] };
      let bOutcome = { attempt_id: 'other-attempt', expected_lead: 'wc-b-lead', state: 'failed', error: 'Wrong attempt error', recovery: true };
      const retryPosts = [];
      const retryTimes = [];
      let pollsB = 0;
      await page.route('**/api/agents', route => {
        pollsB++;
        return route.fulfill({
          json: {
            leads: [{ thread_id: 'b', thread_title: 'B thread', lead_name: 'Beta', project: 'project-b', stage: 'building', restart_eligible: true, restart: bOutcome, counts: { total: 1 }, session: lead2, asides: [] }],
            machines: [],
          },
        });
      });
      await page.route('**/api/threads/b/restart', async route => {
        const body = route.request().postDataJSON();
        retryPosts.push(body);
        retryTimes.push(Date.now());
        if (retryPosts.length <= 2) {
          await route.abort('failed');
          return;
        }
        lead2 = { name: 'wc-b-lead-2', role: 'lead', display_title: 'B thread', live: true, state: 'idle', children: [] };
        bOutcome = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'succeeded', replacement: 'wc-b-lead-2' };
        await route.fulfill({ status: 201, json: bOutcome });
      });

      await openPage(page, context, '/app/agents?lead=b&agent=wc-b-lead');
      const pollsBeforeClick = pollsB;
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect.poll(() => retryPosts.length, { timeout: 15000 }).toBe(3);
      expect(pollsB).toBeGreaterThan(pollsBeforeClick);
      expect(retryTimes[1] - retryTimes[0]).toBeGreaterThanOrEqual(750);
      expect(retryTimes[2] - retryTimes[1]).toBeGreaterThanOrEqual(750);
      expect(retryPosts[1]).toEqual(retryPosts[0]);
      expect(retryPosts[2]).toEqual(retryPosts[0]);
      await expect(page.locator('.agents-restart-error')).toHaveCount(0);
      await expect(page).toHaveURL(/agent=wc-b-lead-2/);
    });

    test('live restart respects user selection changes while pending', async ({ page }) => {
      const worker = { name: 'wc-a-worker', role: 'worker', display_title: 'Worker task', live: true, state: 'working', children: [] };
      let lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [worker] };
      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', restart_eligible: true, counts: { total: 2 }, session: lead, asides: [] }],
          machines: [],
        },
      }));
      let releasePost;
      const postGate = new Promise(resolve => { releasePost = resolve; });
      await page.route('**/api/threads/a/restart', async route => {
        const body = route.request().postDataJSON();
        await postGate;
        lead = { name: 'wc-a-lead-2', role: 'lead', display_title: 'A thread', live: true, state: 'idle', children: [worker] };
        await route.fulfill({ status: 201, json: { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'succeeded', replacement: 'wc-a-lead-2' } });
      });

      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-status')).toHaveText('Restarting lead…');

      if (label === 'phone') await page.getByRole('button', { name: '‹ Alpha' }).click();
      await page.locator('[data-session="wc-a-worker"]').click();
      await expect(page).toHaveURL(/agent=wc-a-worker/);
      await expect(page.locator('#agents-side')).toContainText('Worker task');

      releasePost();
      await expect.poll(() => page.locator('[data-session="wc-a-lead-2"]').count()).toBe(1);
      await expect(page).toHaveURL(/agent=wc-a-worker/);
      await expect(page.locator('#agents-side')).toContainText('Worker task');
    });

    test('live restart keeps failure and recovery link visible across refresh and refreshes on stale 409', async ({ page }) => {
      let lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [] };
      let eligible = true;
      let restartOutcome = null;
      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', restart_eligible: eligible, restart: restartOutcome, counts: { total: 1 }, session: lead, asides: [] }],
          machines: [],
        },
      }));
      await page.route('**/api/threads/a/restart', async route => {
        const body = route.request().postDataJSON();
        // Old lead disappears from tree after stopping and replacement fails.
        lead = { name: 'wc-a-lead-stopped', role: 'lead', display_title: 'A thread', live: false, state: 'finished', children: [] };
        eligible = false;
        restartOutcome = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'failed', error: 'Replacement could not start: no accounts', recovery: true };
        await route.fulfill({ status: 200, json: restartOutcome });
      });

      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-error')).toHaveText('Replacement could not start: no accounts');
      const link = page.locator('.agents-restart-recovery');
      await expect(link).toHaveAttribute('href', '/wheelchair/app/thread?id=a');
      await triggerPolls(page);
      await expect(page.locator('.agents-restart-error')).toHaveText('Replacement could not start: no accounts');
      await expect(link).toBeVisible();

      // Stale 409 refreshes so the old selection does not encourage restarting the wrong session.
      await page.unroute('**/api/agents');
      await page.unroute('**/api/threads/a/restart');
      let leadB = { name: 'wc-b-lead', role: 'lead', display_title: 'B thread', live: true, state: 'working', children: [] };
      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [{ thread_id: 'b', thread_title: 'B thread', lead_name: 'Beta', project: 'project-b', stage: 'building', restart_eligible: true, counts: { total: 1 }, session: leadB, asides: [] }],
          machines: [],
        },
      }));
      await page.route('**/api/threads/b/restart', async route => {
        leadB = { name: 'wc-b-lead-2', role: 'lead', display_title: 'B thread', live: true, state: 'idle', children: [] };
        await route.fulfill({ status: 409, json: { error: 'lead changed' } });
      });
      await openPage(page, context, '/app/agents?lead=b&agent=wc-b-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-error')).toHaveText('lead changed');
      await expect(page.locator('#agents-side').getByRole('button', { name: 'Restart lead' })).toHaveCount(0);
      if (label === 'phone') await page.getByRole('button', { name: '‹ Beta' }).click();
      await expect(page.locator('[data-session="wc-b-lead-2"]')).toBeVisible();
    });

    test('live restart preserves failure and recovery link across reload and ignores another tab failure', async ({ page }) => {
      let lead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [] };
      let eligible = true;
      let restartOutcome = null;
      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', restart_eligible: eligible, restart: restartOutcome, counts: { total: 1 }, session: lead, asides: [] }],
          machines: [],
        },
      }));
      await page.route('**/api/threads/a/restart', async route => {
        const body = route.request().postDataJSON();
        // Old lead disappears from tree after stopping and replacement fails.
        lead = { name: 'wc-a-lead-stopped', role: 'lead', display_title: 'A thread', live: false, state: 'finished', children: [] };
        eligible = false;
        restartOutcome = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'failed', error: 'Replacement could not start: no accounts', recovery: true };
        await route.fulfill({ status: 200, json: restartOutcome });
      });

      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-error')).toHaveText('Replacement could not start: no accounts');
      await expect(page.locator('.agents-restart-recovery')).toHaveAttribute('href', '/wheelchair/app/thread?id=a');

      await page.reload();
      await expect(page.locator('.agents-restart-error')).toHaveText('Replacement could not start: no accounts');
      await expect(page.locator('.agents-restart-recovery')).toHaveAttribute('href', '/wheelchair/app/thread?id=a');

      const otherTab = await page.context().newPage();
      try {
        await otherTab.route('**/api/agents', route => route.fulfill({
          json: {
            leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', restart_eligible: eligible, restart: restartOutcome, counts: { total: 1 }, session: lead, asides: [] }],
            machines: [],
          },
        }));
        await openPage(otherTab, context, '/app/agents?lead=a&agent=wc-a-lead');
        await expect(otherTab.locator('.agents-restart-error')).toHaveCount(0);
        await expect(otherTab.locator('.agents-restart-recovery')).toHaveCount(0);
      } finally {
        await otherTab.unrouteAll({ behavior: 'ignoreErrors' });
        await otherTab.close();
      }
    });

    test('live restart reconciles pending outcome after reload, ignores unrelated attempt, and retries lost POST with same identity', async ({ page }) => {
      let currentLead = { name: 'wc-a-lead', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [] };
      let restartOutcome = null;
      let postCount = 0;
      let phase = 'before-reload';
      await page.route('**/api/agents', route => {
        if (phase === 'after-reload-pending') {
          currentLead = { name: 'wc-a-lead-2', role: 'lead', display_title: 'A thread', live: true, state: 'waiting', waiting_on: { label: 'Waiting for account slot' }, children: [] };
          restartOutcome = { attempt_id: restartOutcome.attempt_id, expected_lead: 'wc-a-lead', state: 'pending', replacement: 'wc-a-lead-2', waiting_reason: 'Waiting for Antigravity (third party) quota' };
        } else if (phase === 'after-reload-succeeded') {
          currentLead = { name: 'wc-a-lead-2', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [] };
          restartOutcome = { attempt_id: restartOutcome.attempt_id, expected_lead: 'wc-a-lead', state: 'succeeded', replacement: 'wc-a-lead-2' };
        }
        return route.fulfill({
          json: {
            leads: [{ thread_id: 'a', thread_title: 'A thread', lead_name: 'Alpha', project: 'project-a', stage: 'building', restart_eligible: true, restart: restartOutcome, counts: { total: 1 }, session: currentLead, asides: [] }],
            machines: [],
          },
        });
      });
      await page.route('**/api/threads/a/restart', async route => {
        postCount++;
        const body = route.request().postDataJSON();
        restartOutcome = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'pending' };
        await route.fulfill({ status: 202, json: restartOutcome });
      });

      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-status')).toHaveText('Restarting lead…');
      expect(postCount).toBe(1);

      phase = 'after-reload-pending';
      await page.reload();
      await expect(page).toHaveURL(/agent=wc-a-lead-2/);
      await expect(page.locator('#agents-side')).toContainText('Waiting for account slot');
      await expect(page.locator('.agents-restart-status')).toHaveText('Waiting for Antigravity (third party) quota');
      expect(postCount).toBe(1);

      phase = 'after-reload-succeeded';
      await expect(page.locator('#agents-side')).toContainText('Working', { timeout: 15000 });
      await expect(page.locator('.agents-restart-status')).toHaveCount(0);
      await page.reload();
      await expect(page.locator('#agents-side')).toContainText('Working');
      await expect(page.locator('.agents-restart-status')).toHaveCount(0);

      // Lost POST across reload with an unrelated attempt in GET /api/agents.
      await page.unroute('**/api/agents');
      await page.unroute('**/api/threads/a/restart');
      let leadB = { name: 'wc-b-lead', role: 'lead', display_title: 'B thread', live: true, state: 'working', children: [] };
      let outcomeB = { attempt_id: 'other-attempt', expected_lead: 'wc-b-lead', state: 'failed', error: 'Wrong attempt error', recovery: true };
      const postsB = [];
      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [{ thread_id: 'b', thread_title: 'B thread', lead_name: 'Beta', project: 'project-b', stage: 'building', restart_eligible: true, restart: outcomeB, counts: { total: 1 }, session: leadB, asides: [] }],
          machines: [],
        },
      }));
      await page.route('**/api/threads/b/restart', async route => {
        const body = route.request().postDataJSON();
        postsB.push(body);
        if (postsB.length === 1) {
          await route.abort('failed');
          return;
        }
        leadB = { name: 'wc-b-lead-2', role: 'lead', display_title: 'B thread', live: true, state: 'idle', children: [] };
        outcomeB = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'succeeded', replacement: 'wc-b-lead-2' };
        await route.fulfill({ status: 201, json: outcomeB });
      });

      await openPage(page, context, '/app/agents?lead=b&agent=wc-b-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect.poll(() => postsB.length).toBe(1);
      await expect(page.locator('.agents-restart-error')).toHaveCount(0);

      await page.reload();
      await expect(page.locator('.agents-restart-error')).toHaveCount(0);
      await expect.poll(() => postsB.length, { timeout: 15000 }).toBe(2);
      expect(postsB[1]).toEqual(postsB[0]);
      await expect(page).toHaveURL(/agent=wc-b-lead-2/);
      await expect(page.locator('.agents-restart-error')).toHaveCount(0);
    });

    test('live restart recovers initiating tab from restart_history when a second tab supersedes latest outcome', async ({ page }) => {
      let currentLead = {
        name: 'wc-a-lead',
        role: 'lead',
        display_title: 'A thread',
        live: true,
        state: 'working',
        children: [{ name: 'wc-a-worker-1', role: 'worker', display_title: 'Worker 1', live: true, state: 'working', children: [] }],
      };
      let restartOutcome = null;
      let restartHistory = [];
      let postsA = 0;
      let phase = 'initial';

      await page.route('**/api/agents', route => {
        if (phase === 'superseded-success') {
          currentLead = { name: 'wc-a-lead-3', role: 'lead', display_title: 'A thread', live: true, state: 'working', children: [] };
        }
        return route.fulfill({
          json: {
            leads: [{
              thread_id: 'a',
              thread_title: 'A thread',
              lead_name: 'Alpha',
              project: 'project-a',
              stage: 'building',
              restart_eligible: true,
              restart: restartOutcome,
              restart_history: restartHistory,
              counts: { total: 1 },
              session: currentLead,
              asides: [],
            }],
            machines: [],
          },
        });
      });

      await page.route('**/api/threads/a/restart', async route => {
        postsA++;
        const body = route.request().postDataJSON();
        restartOutcome = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'pending' };
        await route.fulfill({ status: 200, json: restartOutcome });
      });

      await openPage(page, context, '/app/agents?lead=a&agent=wc-a-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-status')).toHaveText('Restarting lead…');
      expect(postsA).toBe(1);

      // Before first tab's next poll, a second attempt completes and supersedes `restart`.
      // First attempt's replacement (wc-a-lead-2) has also disappeared behind wc-a-lead-3.
      const firstAttemptId = restartOutcome.attempt_id;
      const firstHistory = { attempt_id: firstAttemptId, expected_lead: 'wc-a-lead', state: 'succeeded', replacement: 'wc-a-lead-2' };
      const secondOutcome = { attempt_id: 'att-second-tab', expected_lead: 'wc-a-lead-2', state: 'succeeded', replacement: 'wc-a-lead-3' };
      restartHistory = [firstHistory, secondOutcome];
      restartOutcome = secondOutcome;
      phase = 'superseded-success';

      // First tab resolves its own attempt from restart_history without extra POSTs and without applying second outcome.
      await expect(page.locator('.agents-restart-status')).toHaveCount(0, { timeout: 15000 });
      await expect(page).toHaveURL(/agent=wc-a-lead-2/);
      expect(page.url()).not.toContain('wc-a-lead-3');
      expect(postsA).toBe(1);

      // Verify user-selection guard and failed first attempt recovery across reload when superseded by second attempt.
      await page.unroute('**/api/agents');
      await page.unroute('**/api/threads/a/restart');
      let leadB = {
        name: 'wc-b-lead',
        role: 'lead',
        display_title: 'B thread',
        live: true,
        state: 'working',
        children: [{ name: 'wc-b-worker-1', role: 'worker', display_title: 'Worker 1', live: true, state: 'working', children: [] }],
      };
      let outcomeB = null;
      let historyB = [];
      let postsB = 0;

      await page.route('**/api/agents', route => route.fulfill({
        json: {
          leads: [{
            thread_id: 'b',
            thread_title: 'B thread',
            lead_name: 'Beta',
            project: 'project-b',
            stage: 'building',
            restart_eligible: true,
            restart: outcomeB,
            restart_history: historyB,
            counts: { total: 1 },
            session: leadB,
            asides: [],
          }],
          machines: [],
        },
      }));
      await page.route('**/api/threads/b/restart', async route => {
        postsB++;
        const body = route.request().postDataJSON();
        outcomeB = { attempt_id: body.attempt_id, expected_lead: body.expected_lead, state: 'pending' };
        await route.fulfill({ status: 200, json: outcomeB });
      });

      await openPage(page, context, '/app/agents?lead=b&agent=wc-b-lead');
      await page.locator('#agents-side').getByRole('button', { name: 'Restart lead' }).click();
      await page.locator('.agents-restart-confirm').getByRole('button', { name: 'Confirm restart' }).click();
      await expect(page.locator('.agents-restart-status')).toHaveText('Restarting lead…');
      expect(postsB).toBe(1);

      // User changes selection to worker while pending; then first attempt fails and second attempt succeeds.
      if (label === 'phone') await page.getByRole('button', { name: '‹ Beta' }).click();
      await page.locator('[data-session="wc-b-worker-1"]').click();
      await expect(page).toHaveURL(/agent=wc-b-worker-1/);

      const firstBId = outcomeB.attempt_id;
      const firstBFailed = { attempt_id: firstBId, expected_lead: 'wc-b-lead', state: 'failed', error: 'First attempt failed', recovery: true };
      const secondBSucceeded = { attempt_id: 'att-b-2', expected_lead: 'wc-b-lead', state: 'succeeded', replacement: 'wc-b-lead-2' };
      historyB = [firstBFailed, secondBSucceeded];
      outcomeB = secondBSucceeded;
      leadB = {
        name: 'wc-b-lead-2',
        role: 'lead',
        display_title: 'B thread',
        live: true,
        state: 'working',
        children: [{ name: 'wc-b-worker-1', role: 'worker', display_title: 'Worker 1', live: true, state: 'working', children: [] }],
      };

      // Selection remains on worker-1 (user selection guard intact), and reloading on expectedLead shows first attempt's error.
      await expect.poll(() => page.evaluate(() => {
        try { return JSON.parse(sessionStorage.getItem('wheelchair.agents.restartStates') || '{}')?.b?.phase || null; } catch { return null; }
      }), { timeout: 15000 }).toBe('failed');
      await expect(page).toHaveURL(/agent=wc-b-worker-1/);
      expect(postsB).toBe(1);

      await openPage(page, context, '/app/agents?lead=b&agent=wc-b-lead');
      await page.reload();
      await expect(page.locator('.agents-restart-error')).toHaveText('First attempt failed');
      await expect(page.locator('.agents-restart-recovery')).toHaveCount(0);
      expect(postsB).toBe(1);
    });

    test('sessions URL redirects to Agents', async ({ page }) => {
      await openPage(page, context, '/app/sessions');
      await expect(page).toHaveURL(/\/app\/agents$/);
    });

    test('the New thread screen offers found repositories and earlier projects', async ({ page }) => {
      await openPage(page, context, '/app/threads');
      await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default_project_folder: '/srv/repos' }),
      }));
      context.hub.projects = { found: [{ name: 'listed-only', path: '/srv/repos/listed-only' }] };
      try {
        await page.goto(`${context.server.url}/app/new`);
        await expect(page.locator('#nt-project optgroup[label="In /srv/repos"] option[value="/srv/repos/listed-only"]')).toHaveCount(1);
        await expect(page.locator('#nt-project optgroup[label="Used before"] option[value="/tmp/proj-alpha"]')).toHaveCount(1);
        await expect(page.locator('#nt-project')).toBeEnabled();
        await expect(page.locator('#nt-note')).toHaveText('Only git repositories in /srv/repos are listed.');
        await expect(page.locator('#nt-machine option')).toHaveText(['hub', 'node-2', 'node-3']);
        await noSideScroll(page);
      } finally {
        context.hub.projects = { found: [] };
        await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
          method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default_project_folder: '' }),
        }));
      }
    });

    test('view only blocks input and typing discards mouse and unsent paste', { tag: '@firefox' }, async ({ page }) => {
      const name = context.seed.made['build-one'].sessions[0].name;
      const calls = await mockManagedTyping(page, name);
      const writes = [];
      page.on('request', request => {
        if (request.method() === 'POST' && /\/(keys|typing)$/.test(request.url())) writes.push(request);
      });
      const pane = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(`/${name}/pane`));
      await openPage(page, context, `/app/terminal?name=${name}`);
      await expect(page.locator('.xterm-rows')).toContainText('fake pane');
      expect(new URL((await pane).url()).searchParams.get('history')).toBe('2000');
      await page.locator('.xterm').click();
      await page.keyboard.type('ignored');
      await page.mouse.wheel(0, -500);
      expect(writes).toHaveLength(0);
      await page.getByRole('button', { name: 'View only' }).click();
      await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
      await page.evaluate(() => window.termView._onDataForTest('\x1b[<0;10;20M'));
      await page.waitForTimeout(100);
      expect(calls.filter(c => c.op === 'batch')).toHaveLength(0);
      await page.evaluate(() => window.termView._onDataForTest('x'.repeat(200)));
      await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(1);
      await page.evaluate(() => {
        window.termView._onDataForTest('unsent\r');
        window.termView.switchEl.click();
      });
      await expect.poll(() => calls.some(c => c.op === 'release')).toBe(true);
      await page.reload();
      await expect(page.getByRole('button', { name: 'View only' })).toHaveAttribute('aria-pressed', 'false');
      const before = writes.length;
      await page.locator('.xterm').click();
      await page.keyboard.type('ignored after reload');
      expect(writes).toHaveLength(before);
      expect(calls.filter(c => c.op === 'batch').map(c => c.entries)).toEqual([[{ text: 'x'.repeat(200) }]]);
    });

    test('the terminal sends literal text and named keys in order', async ({ page }) => {
      const name = context.seed.made['build-one'].sessions[0].name;
      const calls = await mockManagedTyping(page, name);
      await openPage(page, context, `/app/terminal?name=${name}`);
      await expect(page.locator('.xterm-rows')).toContainText('fake pane');
      await noSideScroll(page);
      await page.getByRole('button', { name: 'View only' }).click();
      await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
      await page.evaluate(() => { window.termView._onDataForTest('ls;\\'); window.termView._onDataForTest('\r'); });
      await expect.poll(() => calls.filter(c => c.op === 'batch').length).toBe(1);
      expect(calls.find(c => c.op === 'batch').entries).toEqual([{ text: 'ls;\\' }, { key: 'Enter' }]);
    });

    test('the key row sends named keys on a small screen', async ({ page }) => {
      test.skip(label !== 'phone', 'the key row is for touch and narrow screens');
      const name = context.seed.made['build-one'].sessions[0].name;
      const calls = await mockManagedTyping(page, name);
      await openPage(page, context, `/app/terminal?name=${name}`);
      await expect(page.locator('.xterm-rows')).toContainText('fake pane');
      await page.getByRole('button', { name: 'View only' }).click();
      await expect(page.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
      for (const label of ['Esc', 'Tab', 'Ctrl-C', 'Up']) await page.getByRole('button', { name: label }).click();
      await expect.poll(() => calls.flatMap(c => c.entries || []).length).toBe(4);
      expect(calls.flatMap(c => c.entries || [])).toEqual(['Escape', 'Tab', 'C-c', 'Up'].map(key => ({ key })));
    });

    test('terminal back link returns to the thread when opened from a thread, else Agents', async ({ page }) => {
      const thread = context.seed.made['build-one'];
      const name = thread.sessions[0].name;
      await openPage(page, context, `/app/terminal?name=${name}`);
      const back = page.locator('#term-back');
      await expect(back).toHaveAttribute('href', '/wheelchair/app/agents');
      await expect(back).toHaveText('← Agents');

      await openPage(page, context, `/app/terminal?name=${name}&thread=${encodeURIComponent(thread.id)}`);
      await expect(back).toHaveAttribute('href', `/wheelchair/app/thread?id=${encodeURIComponent(thread.id)}`);
      await expect(back).toHaveText('← Back to thread');
      await back.click();
      await expect(page).toHaveURL(new RegExp(`/wheelchair/app/thread\\?id=${thread.id}$`));
    });
  });
}

test('Agents dock and full screen keep one Typing owner through the real hub', async ({ page }) => {
  const machine = terminalMachine();
  const fixture = await setupTerminal({
    cwd: process.env.WC_TYPING_SOURCE,
    version: process.env.WC_TYPING_SOURCE_COMMIT,
    terminal: machine.terminal,
  });
  try {
    await openPage(page, fixture, `/app/agents?lead=${fixture.id}&agent=${fixture.name}`);
    await page.getByRole('button', { name: 'Open terminal' }).click();
    const terminal = page.locator('#agents-terminal');
    await expect(terminal.locator('.xterm-rows')).toContainText('fixture ready');
    await terminal.getByRole('button', { name: 'View only' }).click();
    await expect(terminal.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
    await page.keyboard.insertText('dock');
    await expect(terminal.locator('.xterm-rows')).toContainText('dock');
    await terminal.getByRole('button', { name: 'Full screen', exact: true }).click();
    await expect(terminal.getByRole('button', { name: 'Typing', exact: true })).toBeVisible();
    await terminal.locator('.xterm-helper-textarea').focus();
    await page.keyboard.insertText(' full');
    await expect(terminal.locator('.xterm-rows')).toContainText('dock full');
    expect(machine.calls.map(call => call.op)).toEqual(['acquire', 'batch', 'batch']);
    await terminal.getByRole('button', { name: 'Close', exact: true }).click();
    await expect.poll(() => machine.owner).toBeNull();
    expect(machine.calls.at(-1)).toMatchObject({ op: 'release', generation: machine.calls[0].generation });
    expect(machine.calls.at(-1)).not.toHaveProperty('cancel');
  } finally { await fixture.stop(); }
});

test('old Features URLs redirect to Projects preserving the query', async ({ page, request }) => {
  const unauthenticated = await request.get(`${context.server.url}/app/features`, { maxRedirects: 0 });
  expect(unauthenticated.status()).toBe(401);
  const signIn = await request.get(`${context.server.url}/?token=${encodeURIComponent(context.server.token)}`, { maxRedirects: 0 });
  const cookie = (signIn.headers()['set-cookie'] || '').split(';')[0];
  expect(cookie).toBeTruthy();
  for (const query of ['', '?machine=hub&project=%2Frepo%2F']) {
    const response = await request.get(`${context.server.url}/app/features${query}`, { maxRedirects: 0, headers: { cookie } });
    expect(response.status()).toBe(302);
    expect(response.headers().location).toBe(`/wheelchair/app/projects${query}`);
    expect(response.headers()['cache-control']).toBe('no-store');
  }
  await openPage(page, context, '/app/projects');
  await page.goto(`${context.server.url}/app/features?machine=hub&project=%2Frepo%2F`);
  await expect(page).toHaveURL(/\/wheelchair\/app\/projects\?machine=hub&project=%2Frepo%2F(?:&tab=work)?$/);
});

test('Projects uses a stacked sidebar at 700px and a compact selector on phones', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 844 });
  await openPage(page, context, '/app/projects');
  await expect(page.locator('.home-side')).toBeVisible();
  await expect(page.locator('#project-picker')).toBeHidden();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('.home-side')).toBeHidden();
  await expect(page.locator('#project-picker')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('catalog uses the hub key and distinguishes same-name paths on desktop and phone', async ({ page }) => {
  const reads = [];
  await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hearth', hub: true, reachable: true, sessions: [] }, { machine: 'offline', reachable: false, sessions: [] }] }));
  await page.route('**/api/new-thread*', r => { reads.push(new URL(r.request().url()).searchParams.get('machine')); return r.fulfill({ json: { found: [{ path: '/a/repo' }, { path: '/b/repo' }], previous: [] } }); });
  await page.route('**/api/project-tools/read', r => r.fulfill({ status: 500, json: { error: 'fixture' } }));
  await openPage(page, context, '/app/projects?machine=hearth&project=%2Fb%2Frepo%2F&tab=settings');
  await expect(page.locator('#side-projects button[data-path="/a/repo"]')).toContainText('/a/repo');
  await expect(page.locator('#side-projects button[data-path="/b/repo"]')).toContainText('/b/repo');
  await expect(page.locator('#project-machine')).toHaveText('hearth');
  await expect(page).toHaveURL(/machine=hub/);
  expect(reads).toEqual(['hub']);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator('#project-picker option')).toContainText(['/a/repo', '/b/repo']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a discovery-only selection and its tool draft survive disconnect and reconnect', async ({ page }) => {
  let reachable = true;
  await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hub', hub: true, reachable, sessions: [] }] }));
  await page.route('**/api/new-thread*', r => r.fulfill({ json: { found: [{ path: '/discovered' }], previous: [] } }));
  await page.route('**/api/project-tools/*', r => r.fulfill({ json: { mode: 'tools', repo: 'o/n', token: { project: '/discovered', baseline: null, key_revision: 1 }, source: { state: 'ok', document: { mcpServers: { web: { type: 'http', url: 'https://example.com' } } } }, checks: {}, keys: [], references: {}, reserved: { exact: [], prefixes: [] }, waiting: [], file_warnings: [] } }));
  await openPage(page, context, '/app/projects?machine=hub&project=%2Fdiscovered&tab=settings');
  await page.getByRole('button', { name: 'Edit web' }).click();
  await page.getByLabel('URL', { exact: true }).fill('https://draft.example');
  reachable = false;
  await expect(page.locator('#side-machines')).toContainText('hub');
  await triggerPolls(page);
  await expect(page.getByLabel('URL', { exact: true })).toHaveValue('https://draft.example');
  await expect(page).toHaveURL(/project=%2Fdiscovered/);
  reachable = true;
  await triggerPolls(page);
  await page.getByRole('tab', { name: 'Work' }).click();
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('URL', { exact: true })).toHaveValue('https://draft.example');
});

test('discovery refresh rejects superseded results and retries failures', async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.setInterval;
    // Observe the response in the page. Counting routed requests alone
    // can advance the clock before discover() schedules its retry.
    const fetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      const response = await fetch(...args);
      if (response.status === 500 && response.url.includes('/api/new-thread')) {
        setTimeout(() => { window.__failureHandled = true; }, 0);
      }
      return response;
    };
    window.__ticks = [];
    window.setInterval = (fn, ms, ...args) => { if (ms === 5000) window.__ticks.push(fn); return original(fn, ms, ...args); };
    const now = Date.now.bind(Date); window.__advance = 0; Date.now = () => now() + window.__advance;
  });
  let revision = 1, calls = 0, release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hub', hub: true, reachable: true, sessions: [] }, { machine: 'off', reachable: false, sessions: [] }] }));
  await page.route('**/api/settings/revision', r => r.fulfill({ json: { settings: `boot:${revision}` } }));
  await page.route('**/api/settings/projects', r => r.fulfill({ json: { settings_revision: `boot:${revision}`, saved_dirs: [], project_verification: {}, default_project_folder: revision === 1 ? '/old' : '/new' } }));
  await page.route('**/api/new-thread*', async r => {
    expect(new URL(r.request().url()).searchParams.get('machine')).toBe('hub');
    const n = ++calls;
    if (n === 1) { await held; return r.fulfill({ json: { found: [{ path: '/stale' }], previous: [] } }); }
    if (n === 2) return r.fulfill({ json: { found: [{ path: '/fresh' }], previous: [] } });
    if (n === 3) return r.fulfill({ status: 500, json: {} });
    return r.fulfill({ json: { found: [{ path: '/retry' }], previous: [] } });
  });
  try {
    await openPage(page, context, '/app/projects');
    await expect.poll(() => calls).toBe(1);
    revision = 2;
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(page.locator('#side-projects')).toContainText('fresh');
    release();
    await page.waitForTimeout(200);
    await expect(page.locator('#side-projects')).not.toContainText('stale');
    await page.evaluate(() => { window.__advance += 61000; window.__ticks.forEach(fn => fn()); });
    await page.waitForFunction(() => window.__failureHandled);
    expect(calls).toBe(3);
    await page.evaluate(() => { window.__advance += 31000; window.__ticks.forEach(fn => fn()); });
    await expect(page.locator('#side-projects')).toContainText('retry');
  } finally { release(); }
});

test('settings snapshots reconcile saved projects in revision order', async ({ page }) => {
  await page.addInitScript(() => { const original = window.setInterval; window.__ticks = []; window.setInterval = (fn, ms, ...args) => { if (ms === 5000) window.__ticks.push(fn); return original(fn, ms, ...args); }; });
  let revision = 1, calls = 0, release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hub', hub: true, reachable: false, sessions: [] }] }));
  await page.route('**/api/settings/revision', r => r.fulfill({ json: { settings: `boot:${revision}` } }));
  await page.route('**/api/settings/projects', async r => {
    const n = ++calls;
    if (n === 2) await held;
    const seq = n === 1 ? 1 : n === 2 ? 2 : 3;
    return r.fulfill({ json: { settings_revision: `boot:${seq}`, saved_dirs: [{ machine: 'hub', path: '/repo', name: ['first', 'stale', 'newest'][seq - 1] }], project_verification: {}, default_project_folder: '' } });
  });
  try {
    await openPage(page, context, '/app/projects');
    await expect(page.locator('#side-projects')).toContainText('first');
    revision = 2;
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect.poll(() => calls).toBe(2);
    revision = 3;
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(page.locator('#side-projects')).toContainText('newest');
    release();
    await page.waitForTimeout(200);
    await expect(page.locator('#side-projects')).toContainText('newest');
    await expect(page.locator('#side-projects')).not.toContainText('stale');
  } finally { release(); }
});


test('a sidebar selection made during a sessions failure normalizes when the hub returns', async ({ page }) => {
  await page.addInitScript(() => { const original = window.setInterval; window.__ticks = []; window.setInterval = (fn, ms, ...args) => { if (ms === 5000) window.__ticks.push(fn); return original(fn, ms, ...args); }; });
  let online = false;
  const reads = [];
  await page.route('**/api/sessions', r => online ? r.fulfill({ json: [{ machine: 'hearth', hub: true, reachable: true, sessions: [] }] }) : r.abort());
  await page.route('**/api/settings/projects', r => r.fulfill({ json: { settings_revision: 'boot:1', saved_dirs: [{ machine: 'hearth', path: '/recovery', name: 'recovery' }], project_verification: {} } }));
  await page.route('**/api/new-thread*', r => r.fulfill({ json: { found: [{ path: '/recovery' }], previous: [] } }));
  await page.route('**/api/project-tools/read', r => { reads.push(r.request().postDataJSON()); return r.fulfill({ status: 500, json: { error: 'fixture' } }); });
  await openPage(page, context, '/app/projects');
  const row = page.locator('#side-projects button[data-path="/recovery"]');
  await expect(row).toHaveAttribute('data-machine', 'hearth');
  await row.click();
  await expect(page).toHaveURL(/machine=hearth/);
  await page.getByRole('tab', { name: 'Settings', exact: true }).click();
  await expect.poll(() => reads.some(r => r.machine === 'hearth' && r.path === '/recovery')).toBe(true);
  online = true;
  await page.evaluate(() => window.__ticks.forEach(fn => fn()));
  await expect(page).toHaveURL(/machine=hub/);
  await expect(row).toHaveCount(1);
  await expect(row).toHaveAttribute('data-machine', 'hub');
  await expect(row).toHaveAttribute('aria-pressed', 'true');
  await expect.poll(() => reads.some(r => r.machine === 'hub' && r.path === '/recovery')).toBe(true);
});

test('Projects sidebar merges entries that differ only by a trailing slash', async ({ page }) => {
  await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'Daybreak', hub: true, reachable: true, sessions: [] }] }));
  await page.route('**/api/threads*', r => r.fulfill({ json: { threads: [{ id: 't1', machine: 'hub', project: '/home/gleam/Projects/wheelchair/', slug: 's1', archived: false, sessions: [] }] } }));
  await page.route('**/api/features', r => r.fulfill({ json: { idea: [{ id: 't1', project: '/home/gleam/Projects/wheelchair/', slug: 's1', status: 'idea' }], planning: [], review: [], building: [], verifying: [], done: [], needs: [] } }));
  await page.route('**/api/settings/projects', r => r.fulfill({ json: { settings_revision: 'boot:1', saved_dirs: [{ machine: 'hub', path: '/home/gleam/Projects/wheelchair', name: '' }], project_verification: {}, default_project_folder: '/home/gleam/Projects' } }));
  await page.route('**/api/new-thread*', r => r.fulfill({ json: { found: [{ name: 'wheelchair', path: '/home/gleam/Projects/wheelchair' }], previous: ['/home/gleam/Projects/wheelchair/'] } }));
  await openPage(page, context, '/app/projects?machine=hub&project=%2Fhome%2Fgleam%2FProjects%2Fwheelchair%2F');
  const rows = page.locator('#side-projects button[data-path]');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toHaveAttribute('data-path', '/home/gleam/Projects/wheelchair');
  await expect(rows.first()).toContainText('1');
  await expect(rows.first()).toHaveAttribute('aria-pressed', 'true');
});

test('Threads page picks the first project lead when duplicate path spellings exist', async ({ page }) => {
  await page.route('**/api/project-lead', r => r.fulfill({ json: { on: true } }));
  await page.route('**/api/threads*', r => r.fulfill({
    json: {
      threads: [
        { id: 'lead-newest', project_lead: true, machine: 'hub', machine_key: 'hub', project: '/srv/dup/', title: 'dup lead', updated_at: '2026-11-28T02:00:00.000Z', created_at: '2026-11-28T02:00:00.000Z', sessions: [] },
        { id: 'lead-older', project_lead: true, machine: 'hub', machine_key: 'hub', project: '/srv/dup', title: 'dup lead', updated_at: '2026-11-28T01:00:00.000Z', created_at: '2026-11-28T01:00:00.000Z', sessions: [] },
        { id: 'work-1', machine: 'hub', machine_key: 'hub', project: '/srv/dup', title: 'Fix thing', updated_at: '2026-11-28T02:00:00.000Z', created_at: '2026-11-28T02:00:00.000Z', sessions: [] },
      ],
    },
  }));
  await page.route('**/api/features', r => r.fulfill({ json: { idea: [], planning: [], review: [], building: [], verifying: [], done: [], needs: [] } }));
  await openPage(page, context, '/app/threads');
  const leadLink = page.locator('li.lead-row a.row-link');
  await expect(leadLink).toHaveCount(1);
  await expect(leadLink).toHaveAttribute('href', '/wheelchair/app/thread?id=lead-newest');
});

test('Threads cache selects legacy leads only when no retired record is known', async ({ page }) => {
  await page.addInitScript(() => {
    sessionStorage.setItem('wheelchair.threadList', JSON.stringify({ leadsOn: true, threads: [
      { id: 'legacy-first', project_lead: true, machine: 'hub', machine_key: 'hub', project: '/srv/legacy/' },
      { id: 'legacy-second', project_lead: true, machine: 'hub', machine_key: 'hub', project: '/srv/legacy' },
      { id: 'work-legacy', machine: 'hub', machine_key: 'hub', project: '/srv/legacy', title: 'Legacy work' },
      { id: 'retired', project_lead: true, project_lead_retired: true, machine: 'hub', machine_key: 'hub', project: '/srv/retired' },
      { id: 'current', project_lead: true, project_lead_retired: false, machine: 'hub', machine_key: 'hub', project: '/srv/retired' },
      { id: 'work-retired', machine: 'hub', machine_key: 'hub', project: '/srv/retired', title: 'Retired work' },
    ] }));
  });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  await page.route('**/api/threads?view=list', async r => { await pending; await r.fulfill({ json: { threads: [] } }); });
  try {
    await openPage(page, context, '/app/threads');
    await expect(page.locator('.lead-row a[href$="id=legacy-first"]')).toHaveCount(1);
    await expect(page.locator('.lead-row a[href$="id=retired"]')).toHaveCount(0);
    await expect(page.locator('.lead-row a[href$="id=current"]')).toHaveCount(0);
  } finally { release(); }
});

test.describe('feature pipeline', () => {
  const CANONICAL_STAGES = [
    ['idea', 'Idea'],
    ['planning', 'Planning'],
    ['review', 'Review'],
    ['ready', 'Ready to build'],
    ['building', 'Building'],
    ['verifying', 'Verifying'],
    ['verified', 'Verified'],
    ['done', 'Done'],
    ['merged', 'Merged'],
  ];

  const emptyFeatures = (overrides = {}) => ({
    idea: [], planning: [], review: [], ready: [], building: [], verifying: [], verified: [], done: [], merged: [], needs: [],
    ...overrides,
  });

  const makeItems = (stage, count, project = '/srv/alpha', prefix = stage) => Array.from({ length: count }, (_, i) => {
    const n = i + 1;
    const id = `${prefix}-${n}`;
    return {
      thread: { id, machine: 'hub', project, slug: `${prefix}-slug-${n}`, title: `${prefix} ${n}`, archived: false, sessions: [] },
      feature: { id, project, slug: `${prefix}-slug-${n}`, status: stage, label: stage === 'building' ? 'Building' : '' },
    };
  });

  async function mockPipeline(page, { projects, getThreads, getFeatures, onFeatures, waitForThreads }) {
    await page.route('**/api/sessions', r => r.fulfill({ json: [{ machine: 'hub', hub: true, reachable: true, sessions: [] }] }));
    await page.route('**/api/settings/projects', r => r.fulfill({
      json: {
        settings_revision: 'boot:1',
        saved_dirs: projects.map(p => ({ machine: 'hub', path: p.path, name: p.name })),
        project_verification: {},
      },
    }));
    await page.route('**/api/new-thread*', r => r.fulfill({
      json: { found: projects.map(p => ({ path: p.path, name: p.name })), previous: [] },
    }));
    await page.route('**/api/threads*', async r => {
      if (waitForThreads) await waitForThreads();
      return r.fulfill({ json: { threads: getThreads() } });
    });
    await page.route('**/api/features', r => {
      if (onFeatures) onFeatures();
      return r.fulfill({ json: getFeatures() });
    });
  }

  test('sparse desktop rail preserves 9 canonical stages, compact empty stops, links, cues and scope metadata', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const planItems = makeItems('planning', 2, '/srv/alpha', 'plan');
    const buildItems = makeItems('building', 1, '/srv/beta', 'build');
    const doneItems = makeItems('done', 1, '/srv/alpha', 'done');
    const all = [...planItems, ...buildItems, ...doneItems];
    await mockPipeline(page, {
      projects: [{ path: '/srv/alpha', name: 'alpha' }, { path: '/srv/beta', name: 'beta' }],
      getThreads: () => all.map(x => x.thread),
      getFeatures: () => emptyFeatures({
        planning: planItems.map(x => x.feature),
        building: buildItems.map(x => x.feature),
        done: doneItems.map(x => x.feature),
        needs: [{ thread_id: planItems[1].thread.id, card_id: 'c1', kind: 'question', title: 'Need input' }],
      }),
    });

    await openPage(page, context, '/app/projects');
    const groups = page.locator('#groups .v-group');
    await expect(groups).toHaveCount(9);
    expect(await groups.evaluateAll(els => els.map(e => [e.dataset.stage, e.querySelector('.stage-head h3').textContent]))).toEqual(CANONICAL_STAGES);

    const boxes = await groups.evaluateAll(els => els.map(el => {
      const r = el.getBoundingClientRect();
      return { stage: el.dataset.stage, empty: el.classList.contains('empty'), hasList: Boolean(el.querySelector('.v-list')), x: r.x, y: r.y, width: r.width };
    }));
    for (let i = 1; i < boxes.length; i++) {
      expect(Math.abs(boxes[i].y - boxes[0].y)).toBeLessThanOrEqual(2);
      expect(boxes[i].x).toBeGreaterThan(boxes[i - 1].x);
    }
    const emptyBoxes = boxes.filter(b => b.empty);
    const populatedBoxes = boxes.filter(b => !b.empty);
    expect(emptyBoxes).toHaveLength(6);
    for (const b of emptyBoxes) expect(b.hasList).toBe(false);
    expect(Math.max(...emptyBoxes.map(b => b.width))).toBeLessThan(Math.min(...populatedBoxes.map(b => b.width)));

    const planning = page.locator('section[data-stage="planning"]');
    await expect(planning).toHaveClass(/\bhas-waiting\b/);
    await expect(planning.locator('.stage-count')).toHaveText('2');
    const links = planning.locator('a.v-link');
    await expect(links).toHaveCount(2);
    expect(await links.evaluateAll(els => els.map(e => e.getAttribute('href')))).toEqual([
      `/wheelchair/app/thread?id=${planItems[0].thread.id}`,
      `/wheelchair/app/thread?id=${planItems[1].thread.id}`,
    ]);
    await expect(planning.locator('.v-card.feature').nth(0)).not.toHaveClass(/\bwaiting\b/);
    const waitingCard = planning.locator('.v-card.feature').nth(1);
    await expect(waitingCard).toHaveClass(/\bwaiting\b/);
    await expect(waitingCard.locator('.feature-state')).toHaveClass(/\bwarn\b/);
    const waitingGeom = await waitingCard.evaluate(card => {
      const cr = card.getBoundingClientRect();
      const lr = card.querySelector('a.v-link').getBoundingClientRect();
      return {
        leftGap: Math.abs(lr.left - (cr.left + card.clientLeft)),
        widthGap: Math.abs(lr.width - card.clientWidth),
      };
    });
    expect(waitingGeom.leftGap).toBeLessThanOrEqual(1);
    expect(waitingGeom.widthGap).toBeLessThanOrEqual(1);
    await expect(planning.locator('.feature-meta').first()).toHaveText('alpha / plan-slug-1');
    await expect(page.locator('section[data-stage="building"] .feature-meta')).toHaveText('beta / build-slug-1');

    await page.locator('#side-projects button[data-path="/srv/alpha"]').click();
    await expect(planning.locator('.feature-meta').first()).toHaveText('plan-slug-1');
    await expect(page.locator('section[data-stage="building"]')).toHaveClass(/\bempty\b/);
  });

  test('empty scope shows empty message once without rail, and delayed selected-project index hides empty until ready', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    let featuresPayload = emptyFeatures();
    let threadsPayload = [];
    let holdThreads = false;
    let releaseThreads;
    let featuresSent = false;

    await mockPipeline(page, {
      projects: [{ path: '/srv/alpha', name: 'alpha' }],
      getThreads: () => threadsPayload,
      getFeatures: () => featuresPayload,
      onFeatures: () => { featuresSent = true; },
      waitForThreads: () => holdThreads ? new Promise(resolve => { releaseThreads = resolve; }) : Promise.resolve(),
    });

    await openPage(page, context, '/app/projects');
    await expect(page.locator('#empty')).toHaveCount(1);
    await expect(page.locator('#empty')).toBeVisible();
    await expect(page.locator('#empty')).toHaveText('No features yet. Start a thread to begin one.');
    await expect(page.locator('#stages-wrap')).toBeHidden();
    await expect(page.locator('#stages-overflow')).toBeHidden();
    await expect(page.locator('#groups .v-group')).toHaveCount(0);

    const buildItems = makeItems('building', 1, '/srv/alpha', 'delayed');
    featuresPayload = emptyFeatures({ building: buildItems.map(x => x.feature) });
    threadsPayload = buildItems.map(x => x.thread);
    holdThreads = true;
    featuresSent = false;

    try {
      await page.goto(`${context.server.url}/app/projects?machine=hub&project=%2Fsrv%2Falpha`);
      await expect.poll(() => featuresSent).toBe(true);
      await page.waitForTimeout(100);
      await expect(page.locator('#empty')).toBeHidden();
      await expect(page.locator('#stages-wrap')).toBeHidden();

      holdThreads = false;
      releaseThreads?.();
      await expect(page.locator('#stages-wrap')).toBeVisible();
      await expect(page.locator('section[data-stage="building"] .feature')).toHaveCount(1);
      await expect(page.locator('#empty')).toBeHidden();
    } finally {
      releaseThreads?.();
    }
  });

  test('preview limits, boundary, and keyboard expand/collapse keep other stages independent', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const idea = makeItems('idea', 4, '/srv/alpha', 'idea');
    const building = makeItems('building', 6, '/srv/alpha', 'bld');
    const done = makeItems('done', 3, '/srv/alpha', 'done');
    const merged = makeItems('merged', 5, '/srv/alpha', 'mrg');
    const all = [...idea, ...building, ...done, ...merged];

    await mockPipeline(page, {
      projects: [{ path: '/srv/alpha', name: 'alpha' }],
      getThreads: () => all.map(x => x.thread),
      getFeatures: () => emptyFeatures({
        idea: idea.map(x => x.feature),
        building: building.map(x => x.feature),
        done: done.map(x => x.feature),
        merged: merged.map(x => x.feature),
      }),
    });

    await openPage(page, context, '/app/projects');
    await expect(page.locator('section[data-stage="idea"] .feature')).toHaveCount(4);
    await expect(page.locator('section[data-stage="idea"] .show-all-btn')).toHaveCount(0);
    await expect(page.locator('section[data-stage="done"] .feature')).toHaveCount(3);
    await expect(page.locator('section[data-stage="done"] .show-all-btn')).toHaveCount(0);

    const bld = page.locator('section[data-stage="building"]');
    const mrg = page.locator('section[data-stage="merged"]');
    await expect(bld.locator('.stage-count')).toHaveText('6');
    await expect(bld.locator('.feature')).toHaveCount(4);
    const showAll = bld.locator('.show-all-btn');
    await expect(showAll).toHaveText('Show all 6');
    await expect(showAll).toHaveAttribute('aria-expanded', 'false');
    await expect(showAll).toHaveAttribute('aria-controls', 'stage-list-building');
    await expect(showAll).toHaveAttribute('aria-label', 'Show all 6 in Building');

    await expect(mrg.locator('.stage-count')).toHaveText('5');
    await expect(mrg.locator('.feature')).toHaveCount(3);
    await expect(mrg.locator('.show-all-btn')).toHaveText('Show all 5');

    await showAll.focus();
    await page.keyboard.press('Enter');
    await expect(bld.locator('.feature')).toHaveCount(6);
    await expect(mrg.locator('.feature')).toHaveCount(3);
    await expect(mrg.locator('.show-all-btn')).toHaveAttribute('aria-expanded', 'false');

    const topFewer = bld.locator('.show-all-btn[data-pos="top"]');
    const bottomFewer = bld.locator('.show-all-btn[data-pos="bottom"]');
    await expect(topFewer).toBeFocused();
    await expect(topFewer).toHaveText('Show fewer');
    await expect(topFewer).toHaveAttribute('aria-expanded', 'true');
    await expect(bottomFewer).toBeVisible();
    await expect(bottomFewer).toHaveText('Show fewer');

    await bottomFewer.focus();
    await page.keyboard.press('Enter');
    await expect(bld.locator('.feature')).toHaveCount(4);
    await expect(bld.locator('.show-all-btn')).toBeFocused();
    await expect(bld.locator('.show-all-btn')).toBeVisible();
    await expect(bld.locator('.show-all-btn')).toHaveAttribute('aria-expanded', 'false');
    await expect(mrg.locator('.feature')).toHaveCount(3);
  });

  test('scope switching isolates expansions for All projects and selected projects and restores on return', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    const alpha = makeItems('building', 6, '/srv/alpha', 'a');
    const beta = makeItems('building', 6, '/srv/beta', 'b');
    const all = [...alpha, ...beta];

    await mockPipeline(page, {
      projects: [{ path: '/srv/alpha', name: 'alpha' }, { path: '/srv/beta', name: 'beta' }],
      getThreads: () => all.map(x => x.thread),
      getFeatures: () => emptyFeatures({ building: all.map(x => x.feature) }),
    });

    await openPage(page, context, '/app/projects');
    const bld = page.locator('section[data-stage="building"]');
    await expect(bld.locator('.feature')).toHaveCount(4);
    await bld.locator('.show-all-btn').click();
    await expect(bld.locator('.feature')).toHaveCount(12);

    await page.locator('#side-projects button[data-path="/srv/alpha"]').click();
    await expect(bld.locator('.feature')).toHaveCount(4);
    await bld.locator('.show-all-btn').click();
    await expect(bld.locator('.feature')).toHaveCount(6);

    await page.locator('#side-projects button[data-path="/srv/beta"]').click();
    await expect(bld.locator('.feature')).toHaveCount(4);

    await page.locator('#side-projects .side-row', { hasText: 'All projects' }).click();
    await expect(bld.locator('.feature')).toHaveCount(12);

    await page.locator('#side-projects button[data-path="/srv/alpha"]').click();
    await expect(bld.locator('.feature')).toHaveCount(6);

    await page.locator('#side-projects button[data-path="/srv/beta"]').click();
    await expect(bld.locator('.feature')).toHaveCount(4);
  });

  test('open-stage live refresh preserves or falls back focus, retains expansion across cap, and does not steal outside focus', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => {
      const original = window.setInterval;
      window.__ticks = [];
      window.setInterval = (fn, ms, ...args) => {
        if (ms === 5000) window.__ticks.push(fn);
        return original(fn, ms, ...args);
      };
    });

    const pool = makeItems('building', 8, '/srv/alpha', 'live');
    let current = pool.slice(0, 6);
    await mockPipeline(page, {
      projects: [{ path: '/srv/alpha', name: 'alpha' }],
      getThreads: () => current.map(x => x.thread),
      getFeatures: () => emptyFeatures({ building: current.map(x => x.feature) }),
    });

    await openPage(page, context, '/app/projects');
    const bld = page.locator('section[data-stage="building"]');
    await bld.locator('.show-all-btn').click();
    await expect(bld.locator('.feature')).toHaveCount(6);

    const link2 = bld.locator(`a.v-link[data-thread-id="${pool[1].thread.id}"]`);
    await link2.focus();
    current = pool.slice(1, 7);
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(bld.locator(`a.v-link[data-thread-id="${pool[6].thread.id}"]`)).toBeVisible();
    await expect(bld.locator(`a.v-link[data-thread-id="${pool[1].thread.id}"]`)).toBeFocused();

    await bld.locator('.show-all-btn[data-pos="top"]').focus();
    current = pool.slice(1, 8);
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(bld.locator('.stage-count')).toHaveText('7');
    await expect(bld.locator('.show-all-btn[data-pos="top"]')).toBeFocused();

    await bld.locator(`a.v-link[data-thread-id="${pool[7].thread.id}"]`).focus();
    current = pool.slice(1, 7);
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(bld.locator('.stage-count')).toHaveText('6');
    await expect(bld.locator('.stage-head h3')).toBeFocused();

    current = pool.slice(1, 5);
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(bld.locator('.feature')).toHaveCount(4);
    await expect(bld.locator('.show-all-btn')).toHaveCount(0);

    current = pool.slice(1, 6);
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(bld.locator('.feature')).toHaveCount(5);
    await expect(bld.locator('.show-all-btn[data-pos="top"]')).toHaveText('Show fewer');

    await page.locator('#new-project-link').focus();
    current = pool.slice(1, 7);
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(bld.locator('.stage-count')).toHaveText('6');
    await expect(page.locator('#new-project-link')).toBeFocused();
  });

  test('narrow desktop rail never wraps, scrolls to trailing empty stops via keyboard, operates heading-edge overflow controls, and focuses heading when last thread polls out', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    await page.addInitScript(() => {
      const original = window.setInterval;
      window.__ticks = [];
      window.setInterval = (fn, ms, ...args) => {
        if (ms === 5000) window.__ticks.push(fn);
        return original(fn, ms, ...args);
      };
    });

    const populated = [
      ...makeItems('idea', 2, '/srv/alpha', 'i'),
      ...makeItems('planning', 2, '/srv/alpha', 'p'),
      ...makeItems('review', 2, '/srv/alpha', 'r'),
      ...makeItems('ready', 2, '/srv/alpha', 'rd'),
      ...makeItems('building', 12, '/srv/alpha', 'b'),
      ...makeItems('verifying', 2, '/srv/alpha', 'vf'),
      ...makeItems('verified', 2, '/srv/alpha', 'vd'),
    ];
    let currentFeatures = emptyFeatures({
      idea: populated.filter(x => x.feature.status === 'idea').map(x => x.feature),
      planning: populated.filter(x => x.feature.status === 'planning').map(x => x.feature),
      review: populated.filter(x => x.feature.status === 'review').map(x => x.feature),
      ready: populated.filter(x => x.feature.status === 'ready').map(x => x.feature),
      building: populated.filter(x => x.feature.status === 'building').map(x => x.feature),
      verifying: populated.filter(x => x.feature.status === 'verifying').map(x => x.feature),
      verified: populated.filter(x => x.feature.status === 'verified').map(x => x.feature),
    });
    let currentThreads = populated.map(x => x.thread);

    await mockPipeline(page, {
      projects: [{ path: '/srv/alpha', name: 'alpha' }],
      getThreads: () => currentThreads,
      getFeatures: () => currentFeatures,
    });

    await openPage(page, context, '/app/projects');
    const groups = page.locator('#groups .v-group');
    await expect(groups).toHaveCount(9);
    const rects = await groups.evaluateAll(els => els.map(el => {
      const r = el.getBoundingClientRect();
      return { x: r.x, y: r.y };
    }));
    for (let i = 1; i < rects.length; i++) {
      expect(Math.abs(rects[i].y - rects[0].y)).toBeLessThanOrEqual(2);
      expect(rects[i].x).toBeGreaterThan(rects[i - 1].x);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);

    const scrollEl = page.locator('#stages-scroll');
    const metrics = await scrollEl.evaluate(el => ({ sw: el.scrollWidth, cw: el.clientWidth }));
    expect(metrics.sw).toBeGreaterThan(metrics.cw);

    await scrollEl.focus();
    await expect(scrollEl).toBeFocused();
    await expect.poll(async () => {
      const state = await page.evaluate(() => {
        const sc = document.getElementById('stages-scroll');
        const last = document.querySelector('section[data-stage="merged"]');
        if (!sc || !last) return { focused: false, reached: false };
        const sr = sc.getBoundingClientRect();
        const lr = last.getBoundingClientRect();
        return {
          focused: document.activeElement === sc,
          reached: sc.scrollLeft > 0 && lr.right <= sr.right + 2 && lr.left >= sr.left - 2,
        };
      });
      if (state.focused && state.reached) return true;
      await page.keyboard.press('ArrowRight');
      return false;
    }, { intervals: [100], timeout: 10000 }).toBe(true);
    await expect(scrollEl).toBeFocused();

    await scrollEl.evaluate(el => { el.scrollLeft = 0; });
    await page.locator('section[data-stage="building"] .show-all-btn').click();
    await expect(page.locator('section[data-stage="building"] .feature')).toHaveCount(12);

    const headBox = await page.locator('#features-heading').boundingBox();
    const overflowBox = await page.locator('#stages-overflow').boundingBox();
    const listBox = await page.locator('section[data-stage="building"] .v-list').boundingBox();
    expect(Math.abs(overflowBox.y - headBox.y)).toBeLessThan(30);
    expect(overflowBox.y + overflowBox.height).toBeLessThan(listBox.y + listBox.height / 2);

    const nextBtn = page.locator('#stages-next');
    const prevBtn = page.locator('#stages-prev');
    for (let i = 0; i < 10 && await nextBtn.isEnabled(); i++) await nextBtn.click();
    await expect(nextBtn).toBeDisabled();
    expect(await scrollEl.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.querySelector('.v-features').contains(document.activeElement))).toBe(true);

    for (let i = 0; i < 10 && await prevBtn.isEnabled(); i++) await prevBtn.click();
    await expect(prevBtn).toBeDisabled();
    expect(await scrollEl.evaluate(el => el.scrollLeft)).toBe(0);
    expect(await page.evaluate(() => document.querySelector('.v-features').contains(document.activeElement))).toBe(true);

    await scrollEl.focus();
    await expect(scrollEl).toBeFocused();
    currentFeatures = emptyFeatures();
    currentThreads = [];
    await page.evaluate(() => window.__ticks.forEach(fn => fn()));
    await expect(page.locator('#stages-wrap')).toBeHidden();
    await expect(page.locator('#empty')).toBeVisible();
    await expect(page.locator('#features-heading')).toBeFocused();
  });
});

test.describe('Agents sidebar collapse', () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  function makeAgentsPayload({ leadId = 'lead-a', titleSuffix = '', pkgTitle = 'Package item 1', pkgState = 'open', pkgStage = 'building', includePkgItem = true } = {}) {
    const internal = { kind: 'internal', key: 'int-1', title: 'Internal helper', status: 'working', started_at: new Date(Date.now() - 120000).toISOString() };
    const worker = { name: `${leadId}-worker`, role: 'worker', display_title: `Worker${titleSuffix}`, live: true, state: 'working', children: [internal] };
    const coord = { name: `${leadId}-coord`, role: 'lead', display_title: `Lead${titleSuffix}`, live: true, state: 'working', children: [worker] };
    const leads = [
      {
        thread_id: leadId,
        thread_title: `Thread ${leadId}`,
        lead_name: 'Alpha',
        project: 'proj-a',
        stage: 'building',
        counts: { total: 3, working: 2 },
        session: coord,
        asides: [],
        question_paths: [[`${leadId}-worker`, `${leadId}-coord`]],
      },
      {
        thread_id: 'lead-b',
        thread_title: 'Thread B',
        lead_name: 'Beta',
        project: 'proj-b',
        stage: 'planning',
        counts: { total: 1, working: 1 },
        session: { name: 'lead-b-coord', role: 'lead', display_title: 'Beta lead', live: true, state: 'working', children: [] },
        asides: [],
      },
    ];
    if (includePkgItem !== null) {
      leads.unshift({
        thread_id: 'pkg-1',
        thread_title: 'Package Coordinator',
        lead_name: 'Coordinator',
        project: 'proj-pkg',
        stage: 'building',
        counts: { total: 1, working: 1 },
        session: { name: 'pkg-coord', role: 'lead', display_title: 'Coordinator', live: true, state: 'working', children: [] },
        package_items: includePkgItem ? [{ item_id: 'item-1', title: pkgTitle, state: pkgState, stage: pkgStage, thread_id: 'member-1', archived: false, lead_name: 'Member 1' }] : [],
        asides: [],
      });
    }
    return { leads, machines: [] };
  }

  async function assertReachable(page, locator, label, hoverFirst = null) {
    if (hoverFirst) await hoverFirst.hover();
    await locator.click({ trial: true });
    const hit = await locator.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(top && (top === el || el.contains(top)));
    });
    expect(hit, `${label} should be topmost at its center`).toBe(true);
  }
  async function clickEdgeTab(edge, tab) {
    await edge.hover();
    await tab.click();
  }

  test('fresh desktop open, independent toggles, divider/outer hover, keyboard, selection preservation, and reload independence', { tag: '@firefox' }, async ({ page }) => {
    const payload = makeAgentsPayload({ includePkgItem: null });
    await page.route('**/api/agents', route => route.fulfill({ json: payload }));
    await openPage(page, context, '/app/agents?lead=lead-a');

    const list = page.locator('#agents-list');
    const side = page.locator('#agents-side');
    const main = page.locator('.agents-main');
    const listEdge = page.locator('.agents-edge-list');
    const sideEdge = page.locator('.agents-edge-side');
    const listTab = page.locator('#agents-list-collapse');
    const sideTab = page.locator('#agents-side-collapse');

    await expect(list).toBeVisible();
    await expect(side).toBeVisible();
    await expect(listTab).toHaveAttribute('aria-controls', 'agents-list');
    await expect(listTab).toHaveAttribute('aria-expanded', 'true');
    await expect(listTab).toHaveAttribute('aria-label', 'Hide the leads list');
    await expect(listTab).toHaveAttribute('title', 'Hide the leads list');
    await expect(sideTab).toHaveAttribute('aria-controls', 'agents-side');
    await expect(sideTab).toHaveAttribute('aria-expanded', 'true');
    await expect(sideTab).toHaveAttribute('aria-label', 'Hide the agent details panel');
    await expect(sideTab).toHaveAttribute('title', 'Hide the agent details panel');
    expect(await listTab.evaluate(el => Boolean(el.closest('#agents')))).toBe(false);
    expect(await sideTab.evaluate(el => Boolean(el.closest('#agents')))).toBe(false);

    // Select an agent and tag the tree DOM node to verify toggles do not re-render.
    await page.locator('[data-session="lead-a-worker"]').click();
    await expect(side).toContainText('Worker');
    await page.locator('.agents-tree').evaluate(el => { el.__sameTree = true; });

    // Hover at each rendered divider and verify tab alignment.
    await page.mouse.move(600, 500);
    await expect(listTab).toHaveCSS('opacity', '0');
    await expect(sideTab).toHaveCSS('opacity', '0');
    const listBox = await list.boundingBox();
    const sideBox = await side.boundingBox();
    const listTabBox = await listTab.boundingBox();
    const sideTabBox = await sideTab.boundingBox();
    expect(Math.abs(listTabBox.x - (listBox.x + listBox.width + 4))).toBeLessThanOrEqual(1);
    expect(Math.abs((sideTabBox.x + sideTabBox.width) - (sideBox.x - 4))).toBeLessThanOrEqual(1);

    await page.mouse.move(listBox.x + listBox.width, listTabBox.y + listTabBox.height / 2);
    await expect(listTab).toHaveCSS('opacity', '1');
    await page.mouse.move(sideBox.x, sideTabBox.y + sideTabBox.height / 2);
    await expect(sideTab).toHaveCSS('opacity', '1');

    // Toggle left closed independently; tree grows, selection and DOM preserved.
    const initialMainWidth = (await main.boundingBox()).width;
    await clickEdgeTab(listEdge, listTab);
    await expect(list).toBeHidden();
    await expect(side).toBeVisible();
    await expect(listEdge).toHaveClass(/is-collapsed/);
    await expect(listTab).toHaveAttribute('aria-expanded', 'false');
    await expect(listTab).toHaveAttribute('aria-label', 'Show the leads list');
    expect((await main.boundingBox()).width - initialMainWidth).toBeGreaterThan(200);
    expect(await page.locator('.agents-tree').evaluate(el => el.__sameTree)).toBe(true);

    // Outer left edge hover reveals collapsed left tab.
    await page.mouse.move(600, 500);
    await expect(listTab).toHaveCSS('opacity', '0');
    await page.mouse.move(4, listTabBox.y + listTabBox.height / 2);
    await expect(listTab).toHaveCSS('opacity', '1');

    // Toggle right closed too; both closed, tree grows again, selection preserved.
    const oneClosedWidth = (await main.boundingBox()).width;
    await page.mouse.move(sideBox.x, sideTabBox.y + sideTabBox.height / 2);
    await sideTab.click();
    await expect(list).toBeHidden();
    await expect(side).toBeHidden();
    await expect(sideEdge).toHaveClass(/is-collapsed/);
    await expect(sideTab).toHaveAttribute('aria-expanded', 'false');
    expect((await main.boundingBox()).width - oneClosedWidth).toBeGreaterThan(300);

    // Outer right edge hover reveals collapsed right tab.
    await page.mouse.move(600, 500);
    await expect(sideTab).toHaveCSS('opacity', '0');
    await page.mouse.move(1276, sideTabBox.y + sideTabBox.height / 2);
    await expect(sideTab).toHaveCSS('opacity', '1');

    // Keyboard Tab focus, :focus-visible outline, Enter and Space activation.
    await page.locator('#app-nav a').last().focus();
    for (let i = 0; i < 10; i++) {
      await page.keyboard.press('Tab');
      if (!(await page.evaluate(() => document.activeElement.closest('#app-nav')))) break;
    }
    await expect(listTab).toBeFocused();
    expect(await listTab.evaluate(el => el.matches(':focus-visible'))).toBe(true);
    expect(await listTab.evaluate(el => getComputedStyle(el).outlineStyle)).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(list).toBeVisible();
    await expect(side).toBeHidden();

    // Select Internal node while details pane is closed, then reopen via keyboard Space.
    await page.locator('[data-internal="int-1"]').click();
    await expect(page).toHaveURL(/internal=int-1/);
    await sideTab.focus();
    await page.keyboard.press('Space');
    await expect(side).toBeVisible();
    await expect(side).toContainText('Internal helper');

    // Re-collapse right, check storage independence and reload persistence.
    await page.keyboard.press('Space');
    await expect(side).toBeHidden();
    expect(await page.evaluate(() => ({
      aList: localStorage.getItem('wheelchair.agents.listCollapsed'),
      aSide: localStorage.getItem('wheelchair.agents.sideCollapsed'),
      tList: localStorage.getItem('wheelchair.listCollapsed'),
      tSide: localStorage.getItem('wheelchair.sideCollapsed'),
      pSide: localStorage.getItem('wheelchair.projects.sideCollapsed'),
    }))).toEqual({ aList: '0', aSide: '1', tList: null, tSide: null, pSide: null });

    await page.reload();
    await expect(list).toBeVisible();
    await expect(side).toBeHidden();
    await expect(page).toHaveURL(/internal=int-1/);
    await sideTab.focus();
    await page.keyboard.press('Enter');
    await expect(side).toContainText('Internal helper');
  });

  test('narrow breakpoint 900/899 preserves saved state and updates tree zoom/controls immediately before next poll', { tag: '@firefox' }, async ({ page }) => {
    const payload = makeAgentsPayload({ includePkgItem: null });
    let agentPolls = 0;
    await page.route('**/api/agents', async route => {
      agentPolls++;
      await route.fulfill({ json: payload });
    });
    await openPage(page, context, '/app/agents?lead=lead-a');
    await expect(page.locator('#agents-list')).toBeVisible();

    // Collapse both on desktop.
    await clickEdgeTab(page.locator('.agents-edge-list'), page.locator('#agents-list-collapse'));
    await clickEdgeTab(page.locator('.agents-edge-side'), page.locator('#agents-side-collapse'));
    await expect(page.locator('#agents-list')).toBeHidden();
    await expect(page.locator('#agents-side')).toBeHidden();

    // Switch to 899px: narrow navigation active, preferences preserved.
    await page.setViewportSize({ width: 899, height: 800 });
    await expect(page.locator('.agents-edge-list')).toBeHidden();
    await expect(page.locator('.agents-edge-side')).toBeHidden();
    await expect(page.locator('.agents-toolbar')).toBeHidden();
    await expect(page.locator('.agents-main')).toBeVisible();
    await page.getByRole('button', { name: '‹ Leads' }).click();
    await expect(page.locator('#agents-list')).toBeVisible();
    await page.locator('.agents-entry', { hasText: 'Alpha' }).click();
    await expect(page.locator('.agents-main')).toBeVisible();

    // Return to 900px: saved closed state recovers.
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(page.locator('#agents-list')).toBeHidden();
    await expect(page.locator('#agents-side')).toBeHidden();
    await expect(page.locator('.agents-toolbar')).toBeVisible();

    // Reopen both, zoom in to 125%, then cross 900 -> 899 -> 900 before any new poll.
    await clickEdgeTab(page.locator('.agents-edge-list'), page.locator('#agents-list-collapse'));
    await clickEdgeTab(page.locator('.agents-edge-side'), page.locator('#agents-side-collapse'));
    const pollsBefore = agentPolls;
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('.agents-zoom')).toHaveText('125%');
    expect(await page.locator('.agents-sizer > .agents-branch').evaluate(el => el.style.transform)).toContain('scale(1.25)');

    await page.setViewportSize({ width: 899, height: 800 });
    await expect(page.locator('.agents-toolbar')).toBeHidden();
    await expect.poll(() => page.locator('.agents-sizer > .agents-branch').evaluate(el => el.style.transform)).toBe('');
    await expect.poll(() => page.locator('.agents-sizer').evaluate(el => el.style.width)).toBe('');

    await page.setViewportSize({ width: 900, height: 800 });
    await expect(page.locator('.agents-toolbar')).toBeVisible();
    await expect(page.locator('.agents-zoom')).toHaveText('125%');
    await expect.poll(() => page.locator('.agents-sizer > .agents-branch').evaluate(el => el.style.transform)).toContain('scale(1.25)');
    expect(agentPolls).toBe(pollsBefore);

    // Also test loading at 899px and crossing to 900px before any new poll.
    await page.setViewportSize({ width: 899, height: 800 });
    await openPage(page, context, '/app/agents?lead=lead-a');
    await expect(page.locator('.agents-tree')).toBeVisible();
    await expect(page.locator('[data-session="lead-a-worker"]')).toBeVisible();
    await expect(page.locator('.agents-toolbar')).toBeHidden();
    const pollsAtNarrowLoad = agentPolls;
    await page.setViewportSize({ width: 900, height: 800 });
    await expect(page.locator('.agents-toolbar')).toBeVisible();
    await page.getByRole('button', { name: 'Zoom in' }).click();
    await expect(page.locator('.agents-zoom')).toHaveText('125%');
    expect(agentPolls).toBe(pollsAtNarrowLoad);
  });

  test('toggle focus and visibility survive a refreshed existing tree', async ({ page }) => {
    let suffix = '';
    await page.route('**/api/agents', route => route.fulfill({ json: makeAgentsPayload({ titleSuffix: suffix, includePkgItem: null }) }));
    await openPage(page, context, '/app/agents?lead=lead-a');

    const listTab = page.locator('#agents-list-collapse');
    await listTab.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#agents-list')).toBeHidden();
    await expect(listTab).toBeFocused();

    suffix = ' v2';
    const refreshed = page.waitForResponse(res => res.url().includes('/api/agents') && res.status() === 200);
    await refreshed;
    await expect(page.locator('[data-session="lead-a-worker"]')).toContainText('Worker v2');
    await expect(listTab).toBeFocused();
    await expect(page.locator('#agents-list')).toBeHidden();
    await expect(listTab).toHaveAttribute('aria-expanded', 'false');
  });

  test('archived-only no-tree shows lead list with tabs hidden, then reapplies saved state on archived package selection', async ({ page }) => {
    await page.addInitScript(() => {
      localStorage.setItem('wheelchair.agents.listCollapsed', '1');
      localStorage.setItem('wheelchair.agents.sideCollapsed', '1');
    });
    const archivedLead = {
      thread_id: 'arch-pkg',
      thread_title: 'Archived Package',
      lead_name: 'Coordinator',
      project: 'proj-arch',
      archived: true,
      archived_at: '2026-01-01T00:00:00Z',
      counts: { total: 1 },
      session: { name: 'arch-coord', role: 'lead', display_title: 'Archived Coord', live: false, state: 'finished', children: [] },
      package_items: [{ item_id: 'arch-1', title: 'Archived Member', state: 'archived', thread_id: 'arch-m1', archived: true, lead_name: 'M1' }],
      asides: [],
    };
    await page.route('**/api/agents', route => route.fulfill({ json: { leads: [archivedLead], machines: [] } }));
    await openPage(page, context, '/app/agents');

    await expect(page.locator('#agents-list')).toBeVisible();
    await expect(page.locator('.agents-edge-list')).toBeHidden();
    await expect(page.locator('.agents-edge-side')).toBeHidden();
    await expect(page.locator('.agents-finished')).toContainText('Archived packages (1)');

    await page.locator('.agents-finished summary').click();
    await page.locator('.agents-finished .agents-entry').click();

    await expect(page.locator('.agents-main')).toBeVisible();
    await expect(page.locator('.agents-edge-list')).toBeVisible();
    await expect(page.locator('.agents-edge-side')).toBeVisible();
    await expect(page.locator('#agents-list')).toBeHidden();
    await expect(page.locator('#agents-side')).toBeHidden();
  });

  test('terminal alignment, tall dock bounds across viewport resize and reload, and fullscreen tab hiding', { tag: '@firefox' }, async ({ page }) => {
    await page.route('**/api/agents', route => route.fulfill({ json: makeAgentsPayload({ includePkgItem: null }) }));
    await page.route('**/api/sessions/*/pane?*', route => route.fulfill({ json: { pane: 'ready' } }));
    await openPage(page, context, '/app/agents?lead=lead-a');

    await page.locator('[data-session="lead-a-worker"]').click();
    await page.getByRole('button', { name: 'Open terminal' }).click();
    const term = page.locator('#agents-terminal');
    await expect(term).toBeVisible();

    const listEdge = page.locator('.agents-edge-list');
    const sideEdge = page.locator('.agents-edge-side');
    const listTab = page.locator('#agents-list-collapse');
    const sideTab = page.locator('#agents-side-collapse');
    const closeBtn = page.locator('#agents-close');
    const fullBtn = page.locator('#agents-full');
    const popBtn = page.locator('#agents-pop');
    const switchBtn = page.locator('#agents-terminal-switch .tv-switch');
    const main = page.locator('.agents-main');

    const assertWithinViewport = async (locator, vh, label) => {
      const box = await locator.boundingBox();
      expect(box, `${label} should have a bounding box`).toBeTruthy();
      expect(box.y, `${label} top should be >= 0`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${label} bottom should be <= ${vh}`).toBeLessThanOrEqual(vh);
    };

    const assertTabsAndDock = async (vh, stage) => {
      await assertReachable(page, listTab, `list tab ${stage}`, listEdge);
      await assertReachable(page, sideTab, `side tab ${stage}`, sideEdge);
      for (const [loc, name] of [[switchBtn, 'typing switch'], [fullBtn, 'full screen'], [popBtn, 'pop out'], [closeBtn, 'close']]) {
        await assertReachable(page, loc, `terminal ${name} ${stage}`);
        await assertWithinViewport(loc, vh, `terminal ${name} ${stage}`);
      }
      const termBox = await term.boundingBox();
      const listTabBox = await listTab.boundingBox();
      const sideTabBox = await sideTab.boundingBox();
      expect(termBox.y).toBeGreaterThan(listTabBox.y + listTabBox.height);
      expect(termBox.y).toBeGreaterThan(sideTabBox.y + sideTabBox.height);
    };

    // Left edge aligns with .agents-main when Leads open and goes to 0 when Leads closed.
    expect((await term.boundingBox()).x).toBe((await main.boundingBox()).x);
    await clickEdgeTab(listEdge, listTab);
    await expect(term).toBeVisible();
    expect((await term.boundingBox()).x).toBe((await main.boundingBox()).x);
    await clickEdgeTab(sideEdge, sideTab);
    await expect(term).toBeVisible();
    expect((await term.boundingBox()).x).toBe((await main.boundingBox()).x);
    await clickEdgeTab(listEdge, listTab);
    await expect(term).toBeVisible();
    expect((await term.boundingBox()).x).toBe((await main.boundingBox()).x);
    await clickEdgeTab(sideEdge, sideTab);
    await expect(page.locator('#agents-side')).toBeVisible();

    // Drag terminal tall, verify tabs and terminal controls are reachable without overlap.
    const resizeBar = page.locator('#agents-resize');
    const rBox = await resizeBar.boundingBox();
    await page.mouse.move(rBox.x + rBox.width / 2, rBox.y + rBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(rBox.x + rBox.width / 2, 10, { steps: 5 });
    await page.mouse.up();

    const savedTall = await page.evaluate(() => Number(localStorage.getItem('agents-terminal-height')));
    expect(savedTall).toBeGreaterThan(450);

    await assertTabsAndDock(800, 'after tall drag');

    // Shorten viewport height to 480: displayed dock shrinks so tabs & controls remain reachable, saved preference retained.
    await page.setViewportSize({ width: 1280, height: 480 });
    await assertTabsAndDock(480, 'in 480 viewport');
    expect(await page.evaluate(() => Number(localStorage.getItem('agents-terminal-height')))).toBe(savedTall);

    // Reload in 480 viewport with tall saved preference.
    await page.reload();
    await page.locator('[data-session="lead-a-worker"]').click();
    await page.getByRole('button', { name: 'Open terminal' }).click();
    await assertTabsAndDock(480, 'after 480 reload');
    expect(await page.evaluate(() => Number(localStorage.getItem('agents-terminal-height')))).toBe(savedTall);

    // Shrink already-open tall dock to 1280x220, then reload at 1280x220, then grow back to 800px.
    await page.setViewportSize({ width: 1280, height: 220 });
    await assertTabsAndDock(220, 'in 220 viewport');
    const shortGrip = await resizeBar.boundingBox();
    await page.mouse.move(shortGrip.x + shortGrip.width / 2, shortGrip.y + shortGrip.height / 2);
    await page.mouse.down();
    await page.mouse.move(shortGrip.x + shortGrip.width / 2, shortGrip.y - 20, { steps: 3 });
    await page.mouse.up();
    expect(await page.evaluate(() => Number(localStorage.getItem('agents-terminal-height')))).toBe(savedTall);

    await page.reload();
    await page.locator('[data-session="lead-a-worker"]').click();
    await page.getByRole('button', { name: 'Open terminal' }).click();
    await assertTabsAndDock(220, 'after 220 reload');
    expect(await page.evaluate(() => Number(localStorage.getItem('agents-terminal-height')))).toBe(savedTall);

    await page.setViewportSize({ width: 1280, height: 800 });
    expect((await term.boundingBox()).height).toBeGreaterThan(450);
    expect(await page.evaluate(() => Number(localStorage.getItem('agents-terminal-height')))).toBe(savedTall);

    // Fullscreen hides both tabs; exit restores them.
    await fullBtn.click();
    await expect(term).toHaveClass(/full/);
    await expect(page.locator('.agents-edge-list')).toBeHidden();
    await expect(page.locator('.agents-edge-side')).toBeHidden();

    await page.keyboard.press('Escape');
    await expect(term).not.toHaveClass(/full/);
    await expect(page.locator('.agents-edge-list')).toBeVisible();
    await expect(page.locator('.agents-edge-side')).toBeVisible();
  });

  test('package selection with closed details replaces agent selection, updates on poll, and keeps tree reachable on narrow default lead', async ({ page }) => {
    let pkgTitle = 'Package item 1';
    let pkgStage = 'building';
    let includePkgItem = true;
    await page.route('**/api/agents', route => route.fulfill({ json: makeAgentsPayload({ pkgTitle, pkgStage, includePkgItem }) }));
    await openPage(page, context, '/app/agents');

    // Select coordinator agent first, then close details pane.
    await page.locator('[data-session="pkg-coord"]').click();
    await expect(page).toHaveURL(/lead=pkg-1&agent=pkg-coord/);
    await clickEdgeTab(page.locator('.agents-edge-side'), page.locator('#agents-side-collapse'));
    await expect(page.locator('#agents-side')).toBeHidden();

    // Select package item while details pane is closed; stale agent param cleared.
    await page.locator('[data-package-item="item-1"]').click();
    await expect(page).not.toHaveURL(/agent=/);
    await expect(page).not.toHaveURL(/internal=/);

    // Poll with updated package item details, then reopen details pane.
    pkgTitle = 'Package item 1 updated';
    pkgStage = 'verified';
    await page.waitForResponse(res => res.url().includes('/api/agents') && res.status() === 200);
    await clickEdgeTab(page.locator('.agents-edge-side'), page.locator('#agents-side-collapse'));
    await expect(page.locator('#agents-side')).toBeVisible();
    await expect(page.locator('#agents-side')).toContainText('Package item 1 updated');
    await expect(page.locator('#agents-side')).toContainText('Verified');

    // Narrow this same view, wait for a response, and confirm package selection and tree remain reachable.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForResponse(res => res.url().includes('/api/agents') && res.status() === 200);
    await expect(page.locator('.agents-main')).toBeVisible();
    await expect(page.locator('#agents-side')).toBeVisible();
    await expect(page.locator('#agents-side')).toContainText('Package item 1 updated');
    await expect(page.locator('#agents-side')).toContainText('Verified');
    await page.setViewportSize({ width: 1280, height: 800 });

    // Start fresh at /app/agents without initial lead query, select package item on default lead, then narrow and poll.
    await openPage(page, context, '/app/agents');
    await page.locator('[data-package-item="item-1"]').click();
    await expect(page).toHaveURL(/\/app\/agents$/);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForResponse(res => res.url().includes('/api/agents') && res.status() === 200);
    await expect(page).toHaveURL(/\/app\/agents$/);
    await expect(page.locator('.agents-main')).toBeVisible();
    await expect(page.locator('#agents-side')).toBeVisible();
    await page.getByRole('button', { name: '‹ Leads' }).click();
    await expect(page.locator('#agents-list')).toBeVisible();

    // Return to desktop, select package item again, and verify clearing on item disappearance.
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.locator('.agents-entry', { hasText: 'Coordinator' }).click();
    await page.locator('[data-package-item="item-1"]').click();
    await expect(page.locator('#agents-side')).toContainText('Package item 1 updated');
    includePkgItem = false;
    await page.waitForResponse(res => res.url().includes('/api/agents') && res.status() === 200);
    await expect(page.locator('#agents-side')).toContainText('Select an agent to see details.');
  });

  test('wide touch-only reveal, hit-testing, touch activation, and reduced motion', async ({ browser }) => {
    const touchCtx = await browser.newContext({ viewport: { width: 1280, height: 800 }, hasTouch: true });
    let page;
    try {
      page = await touchCtx.newPage();
      await page.route('**/api/agents', route => route.fulfill({ json: makeAgentsPayload({ includePkgItem: null }) }));
      await openPage(page, context, '/app/agents?lead=lead-a');

      const media = await page.evaluate(() => ({
        hoverNone: matchMedia('(hover: none)').matches,
        coarse: matchMedia('(pointer: coarse)').matches,
      }));
      expect(media).toEqual({ hoverNone: true, coarse: true });

      const listTab = page.locator('#agents-list-collapse');
      const sideTab = page.locator('#agents-side-collapse');
      await expect(listTab).toHaveCSS('opacity', '0.7');
      await expect(sideTab).toHaveCSS('opacity', '0.7');
      await assertReachable(page, listTab, 'touch list tab');
      await assertReachable(page, sideTab, 'touch side tab');

      await page.emulateMedia({ reducedMotion: 'reduce' });
      expect(await listTab.evaluate(el => getComputedStyle(el).transitionDuration)).toMatch(/^0s$/);

      await listTab.tap();
      await expect(page.locator('#agents-list')).toBeHidden();
      await sideTab.tap();
      await expect(page.locator('#agents-side')).toBeHidden();
    } finally {
      if (page) await page.unrouteAll({ behavior: 'ignoreErrors' });
      await touchCtx.close();
    }
  });
});
