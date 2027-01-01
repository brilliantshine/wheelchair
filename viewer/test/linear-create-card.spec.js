'use strict';

const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');
const { api } = require('./helpers/app');

const NOW = '2026-12-31T12:00:00.000Z';
const LATER = '2026-12-31T12:01:00.000Z';
const NOTICE_AT = '2026-12-31T12:02:00.000Z';

const baseItems = [
  { id: 'item-1', resource: 'label', name: 'Shipping' },
  { id: 'item-2', resource: 'label', name: 'Operations' },
  { id: 'item-3', resource: 'state', name: 'Ready for review', type: 'started', team_id: 'team-1' },
];

const waitingCard = (id = 'lc-waiting', extra = {}) => ({
  id,
  kind: 'linear_create',
  session: 'wc-pl-lead',
  at: NOW,
  created_at: NOW,
  answered: false,
  system: false,
  why: 'These will match the board’s categories and the team’s workflow.',
  workspace: 'Acme Studio',
  workspace_id: 'ws-1',
  person_id: 'person-1',
  team: 'Engineering',
  items: baseItems,
  results: [],
  approved: null,
  sending: null,
  finished_at: null,
  ...extra,
});

const partialCard = (id = 'lc-partial', extra = {}) => ({
  id,
  kind: 'linear_create',
  session: 'wc-pl-lead',
  at: LATER,
  created_at: LATER,
  answered: true,
  answered_at: LATER,
  answered_action: 'picked',
  answered_value: 'create',
  system: false,
  why: 'These will match the board’s categories and the team’s workflow.',
  workspace: 'Acme Studio',
  workspace_id: 'ws-1',
  person_id: 'person-1',
  team: 'Engineering',
  items: baseItems,
  results: [
    { status: 'created', text: 'Created.', at: LATER },
    { status: 'created', text: 'Created.', at: LATER },
    {
      status: 'refused',
      kind: 'not-allowed',
      text: 'Linear refused the workflow state. Ask a workspace admin or Engineering team owner to create “Ready for review” as a state of type started, or give you permission to create workflow states for Engineering.',
      at: LATER,
    },
  ],
  approved: { workspace_id: 'ws-1', person_id: 'person-1', at: LATER },
  sending: null,
  finished_at: LATER,
  ...extra,
});

const noticeCard = (id = 'lc-notice') => ({
  id,
  kind: 'needs',
  reason: 'linear_setup',
  system: true,
  at: NOTICE_AT,
  created_at: NOTICE_AT,
  answered: false,
  title: 'Your board is ready to move to Linear',
  body: 'Review 60 suggestions. Nothing changes until you approve.',
  setup_job: 'job-1',
  setup_state: 'ready',
  setup_active: true,
});

test.describe('Create in Linear card and setup notice', () => {
  test.use({ viewport: { width: 390, height: 1150 } });
  let ctx;
  test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
  test.afterAll(async () => { await ctx?.close(); });
  test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
  test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });

  async function seedLead(cards) {
    await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    const project = await ctx.make({ cli: 'claude', project: '/tmp/project' });
    const leadId = (await api(ctx, '/project-leads', {
      method: 'POST', body: { machine: 'hub', path: '/tmp/project' },
    })).body.thread;
    await ctx.patch(leadId, (t) => {
      t.title = 'Acme Store';
      t.sessions = [{ name: `wc-${leadId}-lead`, role: 'lead', live: true, ready: true, turn_ended: true, queue: [] }];
      t.cards.push(...cards);
    });
    return { projectId: project.id, leadId };
  }

  test('thread renders waiting and partly done cards at phone width, disables on press, and escapes text', async ({ page }) => {
    const { leadId } = await seedLead([
      waitingCard('lc-waiting', { items: [...baseItems] }),
      partialCard('lc-partial'),
    ]);
    await page.goto(`${ctx.server.url}/app/thread?id=${leadId}`);
    const waiting = page.locator('#card-lc-waiting');
    const partial = page.locator('#card-lc-partial');
    await expect(waiting).toContainText('Approval needed');
    await expect(waiting.locator('h3')).toHaveText('Create in Linear?');
    await expect(waiting.locator('h3')).toHaveCSS('font-weight', '700');
    await expect(waiting).toHaveCSS('border-top-color', 'color(srgb 0.44 0.363333 0.208235)');
    await expect(waiting.locator('.lc-eyebrow')).toHaveCSS('color', 'color(srgb 0.945098 0.772549 0.482353)');
    await expect(waiting.locator('.lc-list b').first()).toHaveCSS('font-weight', '700');
    await expect(waiting.locator('.lc-list li').first()).toHaveCSS('border-bottom-color', 'color(srgb 0.208627 0.228235 0.263529)');
    await expect(waiting.locator('.lc-kind').first()).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-eyebrow')).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-tag')).toHaveCSS('color', 'color(srgb 0.611961 0.829804 0.71549)');
    await expect(waiting.locator('.lc-list')).toHaveCSS('border-top-color', 'color(srgb 0.208627 0.228235 0.263529)');
    await expect(partial.locator('.lc-tag')).toHaveCSS('background-color', 'color(srgb 0.140392 0.227451 0.181961)');
    await expect(waiting.locator('.lc-scope')).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-kind.warn')).toHaveCSS('color', 'color(srgb 0.92549 0.821569 0.627451)');
    await expect(partial.locator('.lc-kind.good').first()).toHaveCSS('color', 'color(srgb 0.611961 0.829804 0.71549)');
    await expect(waiting.getByRole('button', { name: "Don't create", exact: true })).toHaveCSS('background-color', 'rgb(35, 38, 45)');
    await expect(partial).toHaveCSS('border-top-color', 'rgb(58, 63, 72)');
    await expect(waiting).toContainText('Acme Studio workspace · Engineering team');
    await expect(waiting).toContainText('Shipping');
    await expect(waiting).toContainText('Operations');
    await expect(waiting).toContainText('Workflow state · In progress');
    await expect(waiting.getByRole('button', { name: 'Create', exact: true })).toBeEnabled();
    await expect(waiting.getByRole('button', { name: "Don't create", exact: true })).toBeEnabled();

    await expect(partial).toContainText('Linear creation');
    await expect(partial.locator('h3')).toHaveText('2 created, 1 not created');
    await expect(partial).toContainText('Label · Created');
    await expect(partial).toContainText('Workflow state · Not created');
    await expect(partial).toContainText('Create approved');
    await expect(page.locator('link[href$="/pages/linear-create-card.css"]')).toHaveCount(1);
    await expect(page.locator('script[src$="/pages/linear-create-card.js"]')).toHaveCount(1);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    expect(overflow).toBe(true);

    if (process.env.LINEAR_CREATE_SHOTS) {
      await waiting.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.LINEAR_CREATE_SHOTS}/waiting-and-partial-390x1150.png` });
    }

    // Pressing once immediately disables both buttons and sends one request.
    let releasePress;
    const held = new Promise((resolve) => { releasePress = resolve; });
    const bodies = [];
    await page.route('**/cards/lc-waiting/press', async (route) => {
      bodies.push(route.request().postDataJSON());
      await held;
      await route.fulfill({ status: 202, contentType: 'application/json', body: '{"queued":false,"approved":true}' });
    });
    await waiting.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(waiting.getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
    await expect(waiting.getByRole('button', { name: "Don't create", exact: true })).toBeDisabled();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({ action: 'picked', value: 'create' });
    releasePress();
  });

  test('notice card opens setup address and dismisses in the thread', async ({ page }) => {
    const { leadId } = await seedLead([noticeCard()]);
    await page.goto(`${ctx.server.url}/app/thread?id=${leadId}`);
    const card = page.locator('#card-lc-notice');
    const link = card.getByRole('link', { name: 'Open setup' });
    await expect(link).toHaveAttribute('href', '/wheelchair/app/projects?machine=hub&project=%2Ftmp%2Fproject&tab=settings#linear-setup');
    await card.getByRole('button', { name: 'Dismiss' }).click();
    await expect(card).toContainText('Dismissed');
    await expect(card.getByRole('link', { name: 'Open setup' })).toHaveCount(0);
  });

  test('untrusted names render as text, never HTML', async ({ page }) => {
    const payload = '<img src=x onerror="window.__xss=1">';
    const { leadId } = await seedLead([
      waitingCard('lc-xss', { why: payload, items: [{ id: 'i1', resource: 'label', name: payload }] }),
    ]);
    await page.goto(`${ctx.server.url}/app/thread?id=${leadId}`);
    const card = page.locator('#card-lc-xss');
    await expect(card).toContainText(payload);
    expect(await page.evaluate(() => Boolean(window.__xss))).toBe(false);
    await expect(card.locator('img')).toHaveCount(0);
  });

  test('popup renders the same create cards and notice card, disables on press, and dismisses notice', async ({ page }) => {
    const { projectId } = await seedLead([waitingCard(), partialCard(), noticeCard()]);
    await page.goto(`${ctx.server.url}/app/thread?id=${projectId}`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const waiting = panel.locator('[data-card="lc-waiting"]');
    const partial = panel.locator('[data-card="lc-partial"]');
    const notice = panel.locator('[data-card="lc-notice"]');

    await expect(waiting.locator('h3')).toHaveText('Create in Linear?');
    await expect(waiting.locator('h3')).toHaveCSS('font-weight', '700');
    await expect(waiting).toHaveCSS('border-top-color', 'color(srgb 0.44 0.363333 0.208235)');
    await expect(waiting.locator('.lc-eyebrow')).toHaveCSS('color', 'color(srgb 0.945098 0.772549 0.482353)');
    await expect(waiting.locator('.lc-list b').first()).toHaveCSS('font-weight', '700');
    await expect(waiting.locator('.lc-list li').first()).toHaveCSS('border-bottom-color', 'color(srgb 0.208627 0.228235 0.263529)');
    await expect(waiting.locator('.lc-kind').first()).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-eyebrow')).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-tag')).toHaveCSS('color', 'color(srgb 0.611961 0.829804 0.71549)');
    await expect(waiting.locator('.lc-list')).toHaveCSS('border-top-color', 'color(srgb 0.208627 0.228235 0.263529)');
    await expect(partial.locator('.lc-tag')).toHaveCSS('background-color', 'color(srgb 0.140392 0.227451 0.181961)');
    await expect(waiting.locator('.lc-scope')).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-kind.warn')).toHaveCSS('color', 'color(srgb 0.92549 0.821569 0.627451)');
    await expect(waiting.getByRole('button', { name: "Don't create", exact: true })).toHaveCSS('background-color', 'rgb(35, 38, 45)');
    await expect(partial).toHaveCSS('border-top-color', 'rgb(58, 63, 72)');
    await expect(waiting).toContainText('Workflow state · In progress');
    await expect(partial.locator('h3')).toHaveText('2 created, 1 not created');
    await expect(partial).toContainText('Create approved');

    if (process.env.LINEAR_CREATE_SHOTS) {
      await page.screenshot({ path: `${process.env.LINEAR_CREATE_SHOTS}/popup-390x1150.png` });
    }

    const link = notice.getByRole('link', { name: 'Open setup' });
    await expect(link).toHaveAttribute('href', '/wheelchair/app/projects?machine=hub&project=%2Ftmp%2Fproject&tab=settings#linear-setup');

    let releasePress;
    const held = new Promise((resolve) => { releasePress = resolve; });
    const bodies = [];
    await page.route('**/cards/lc-waiting/press', async (route) => {
      bodies.push(route.request().postDataJSON());
      await held;
      await route.fulfill({ status: 202, contentType: 'application/json', body: '{"queued":false,"approved":true}' });
    });
    await waiting.getByRole('button', { name: 'Create', exact: true }).click();
    await expect(waiting.getByRole('button', { name: 'Create', exact: true })).toBeDisabled();
    await expect(waiting.getByRole('button', { name: "Don't create", exact: true })).toBeDisabled();
    await expect.poll(() => bodies.length).toBe(1);
    expect(bodies[0]).toEqual({ action: 'picked', value: 'create' });
    releasePress();

    await notice.getByRole('button', { name: 'Dismiss' }).click();
    await expect(notice).toContainText('Dismissed');
    await expect(notice.getByRole('link', { name: 'Open setup' })).toHaveCount(0);
  });

  test('popup on projects page loads linear-create-card assets once and renders styled cards', async ({ page }) => {
    await seedLead([waitingCard(), partialCard(), noticeCard()]);
    await page.goto(`${ctx.server.url}/app/projects?machine=hub&project=%2Ftmp%2Fproject`);
    await page.locator('.wc-asst-float').click();
    const panel = page.locator('.wc-asst-panel');
    const waiting = panel.locator('[data-card="lc-waiting"]');
    const partial = panel.locator('[data-card="lc-partial"]');
    const notice = panel.locator('[data-card="lc-notice"]');

    await expect(waiting.locator('h3')).toHaveText('Create in Linear?');
    await expect(waiting.locator('h3')).toHaveCSS('font-weight', '700');
    await expect(waiting).toHaveCSS('border-top-color', 'color(srgb 0.44 0.363333 0.208235)');
    await expect(waiting.locator('.lc-eyebrow')).toHaveCSS('color', 'color(srgb 0.945098 0.772549 0.482353)');
    await expect(waiting.locator('.lc-list b').first()).toHaveCSS('font-weight', '700');
    await expect(waiting.locator('.lc-list li').first()).toHaveCSS('border-bottom-color', 'color(srgb 0.208627 0.228235 0.263529)');
    await expect(waiting.locator('.lc-kind').first()).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-eyebrow')).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-tag')).toHaveCSS('color', 'color(srgb 0.611961 0.829804 0.71549)');
    await expect(waiting.locator('.lc-list')).toHaveCSS('border-top-color', 'color(srgb 0.208627 0.228235 0.263529)');
    await expect(partial.locator('.lc-tag')).toHaveCSS('background-color', 'color(srgb 0.140392 0.227451 0.181961)');
    await expect(waiting.locator('.lc-scope')).toHaveCSS('color', 'color(srgb 0.613333 0.638431 0.681961)');
    await expect(partial.locator('.lc-kind.warn')).toHaveCSS('color', 'color(srgb 0.92549 0.821569 0.627451)');
    await expect(waiting.getByRole('button', { name: "Don't create", exact: true })).toHaveCSS('background-color', 'rgb(35, 38, 45)');
    await expect(partial).toHaveCSS('border-top-color', 'rgb(58, 63, 72)');
    await expect(partial.locator('h3')).toHaveText('2 created, 1 not created');
    await expect(notice.getByRole('link', { name: 'Open setup' })).toHaveAttribute(
      'href',
      '/wheelchair/app/projects?machine=hub&project=%2Ftmp%2Fproject&tab=settings#linear-setup',
    );
    await expect(page.locator('link[href$="/pages/linear-create-card.css"]')).toHaveCount(1);
    await expect(page.locator('script[src$="/pages/linear-create-card.js"]')).toHaveCount(1);
    const styles = await panel.evaluate((root) => ({
      cardRadius: getComputedStyle(root.querySelector('.wc-asst-card-linear_create')).borderRadius,
      linkDisplay: getComputedStyle(root.querySelector('.wc-setup-open-link')).display,
      linkMarginRight: getComputedStyle(root.querySelector('.wc-setup-open-link')).marginRight,
      overflow: document.documentElement.scrollWidth <= window.innerWidth,
    }));
    expect(styles).toEqual({ cardRadius: '12px', linkDisplay: 'inline-flex', linkMarginRight: '8px', overflow: true });
  });
});
