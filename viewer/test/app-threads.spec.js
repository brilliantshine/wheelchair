'use strict';

// The Threads list and the thread page (docs/plans/app-shell, "Views"), driven in a browser at
// phone width and desktop width against a real viewer server and the fake machine service.
const fs = require('node:fs/promises');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { makeTemp } = require('../../test-support/run-dir');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { api, event } = require('./helpers/app');
const { finishedRound, beforeRound2, onto } = require('./helpers/finished-round');

const SIZES = [
  ['phone', { width: 390, height: 844 }],
  ['desktop', { width: 1280, height: 800 }],
];

async function noSideScroll(page) {
  const wide = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(wide).toBe(false);
}

async function addLaterMessages(id) {
  await ctx.timedTranscript(id, [
    ['human', 'Tell me more about the palette.', '2030-01-01T00:00:00.000Z'],
    ['assistant', Array(100).fill('More information about the palette.').join('\n\n'), '2030-01-01T00:01:00.000Z'],
  ]);
}

async function laneVisibility(project, lane, visible) {
  expect((await api(ctx, '/boards/lanes/' + lane, { method: 'PUT', body: { machine: 'hub', project, visible } })).status).toBe(200);
}
async function place(project, id, lane) {
  expect((await api(ctx, '/boards/items/' + id, { method: 'PUT', body: { machine: 'hub', project, lane } })).status).toBe(200);
}

let ctx; let bin;
test.beforeAll(async () => {
  bin = await makeTemp('browser-done-gh-');
  await fs.writeFile(path.join(bin, 'gh'), `#!/bin/sh\nprintf '%s' '{"state":"OPEN","mergeStateStatus":"CLEAN","headRefName":"t5-branch","baseRefName":"main","headRefOid":"${'a'.repeat(40)}"}'\n`, { mode: 0o755 });
  const oldPath = process.env.PATH; process.env.PATH = `${bin}:${oldPath}`;
  try { ctx = await startWorld({ allowReset: true }); } finally { process.env.PATH = oldPath; }
});
test.beforeEach(async () => { await ctx.reset(); });
test.afterAll(async () => { await ctx?.close(); if (bin) await fs.rm(bin, { recursive: true, force: true }); });

for (const [label, size] of SIZES) {
  test.describe(label, () => {
    test.use({ viewport: size });
    test.beforeEach(async ({ page }) => { await signIn(page, ctx); });
    test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

    const open = (page, id) => page.goto(`${ctx.server.url}/app/thread?id=${id}`);

    test('the header, pins and rows name the round only once there is one to name', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const meta = page.locator('.thread-head .meta').first();
      await open(page, made.id);
      await expect(meta).toBeVisible();
      await expect(meta).not.toContainText('Round');
      await ctx.patch(made.id, (t) => onto(t, beforeRound2()));
      await page.reload();
      await expect(meta).toContainText(/^Round 1 · /);
      await ctx.patch(made.id, (t) => {
        onto(t, finishedRound());
        t.cards.push({ id: 'idea-2', kind: 'idea', session: t.sessions[0].name, at: '2026-01-03T00:00:00.000Z', created_at: '2026-01-03T00:00:00.000Z', answered: false, system: false, bullets: [{ id: 'x', text: 'Filter by date' }] });
        t.pinned.idea = t.cards.at(-1);
      });
      await page.reload();
      await expect(meta).toContainText(label === 'phone' ? /^Round 2 · / : /^Round 2: Second round · /);
      const bar = page.locator('.pin-bar-label');
      await expect(bar).toContainText('Pinned · Round 2: Second round');
      await page.locator('.pin-toggle').click();
      await expect(bar).toContainText('Pinned · Round 2: Second round');
      await page.goto(`${ctx.server.url}/app/threads`);
      await expect(page.locator(`#list .row:has(a[href*="${made.id}"]) .sub`)).toContainText('Round 2: Second round');
    });

    test('a jump-to-bottom button shows only when scrolled well up', { tag: '@firefox' }, async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      for (let i = 0; i < 30; i++) await ctx.post(made.id, { kind: 'needs', title: `Thing ${i}`, body: 'Line one.\nLine two.\nLine three.' });
      await open(page, made.id);
      await expect(page.locator('#chat')).toContainText('Thing 29');
      const jump = page.locator('#jump-bottom');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(jump).toBeHidden();
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect(jump).toBeVisible();
      await jump.click();
      await expect.poll(() => page.evaluate(() => document.body.scrollHeight - (window.innerHeight + window.scrollY))).toBeLessThan(5);
      await expect(jump).toBeHidden();
    });

    test('jumps back to an unanswered decision buried by later messages', { tag: '@firefox' }, async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const question = await ctx.post(made.id, {
        kind: 'question', question: 'Which palette?', fits: 'The palette sets the mood.',
        leaning: 'blue', why: 'Blue matches the rest of the app.',
        options: [{ id: 'blue', label: 'Blue', consequence: 'Use blue.' }, { id: 'green', label: 'Green', consequence: 'Use green.' }],
      });
      await addLaterMessages(made.id);
      await open(page, made.id);
      const jump = page.getByRole('button', { name: 'Jump to decision' });
      const card = page.locator(`#chat #card-${question.id}`);
      await expect(jump).toBeVisible();
      await jump.click();
      await expect(card).toBeFocused();
      await expect(card.getByRole('button', { name: /Blue/ })).toBeInViewport();
      await expect(jump).toBeHidden();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(jump).toBeVisible();
      await ctx.post(made.id, { kind: 'resolve', card: question.id, note: 'Blue.' });
      await expect(card).toHaveClass(/is-answered/);
      await expect(jump).toBeHidden();
    });

    test('a visible pinned offer needs no jump until the pins are folded', { tag: '@firefox' }, async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const offer = await ctx.post(made.id, { kind: 'offer', summary: 'Plan a new palette.' });
      await addLaterMessages(made.id);
      await open(page, made.id);
      const pin = page.locator(`#pinned #card-${offer.id}`);
      const jump = page.getByRole('button', { name: 'Jump to decision' });
      await expect(pin).toBeInViewport();
      await expect(jump).toBeHidden();
      await page.locator('#pinned .pin-toggle').click();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(jump).toBeVisible();
      await jump.click();
      await expect(page.locator(`#chat #card-${offer.id}`)).toBeFocused();
      await expect(jump).toBeHidden();
    });

    test('deferred cards show mode, bullets and locking', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.post(made.id, { kind: 'deferred', mode: 'two-part', bullets: [{ id: 'a', text: 'Later' }] });
      await open(page, made.id);
      const pin = page.locator('#pinned .card-deferred');
      await expect(pin).toContainText('Saved for later · 1 thing');
      await expect(pin).toContainText('You choose what to do with these when this is done.');
      await expect(pin).toContainText('Later');
      await expect(pin.getByRole('button', { name: 'Pull back in' })).toBeVisible();
      await ctx.post(made.id, { kind: 'deferred', mode: 'proof-of-concept', bullets: [{ id: 'b', text: 'Risk' }], locked: true });
      await page.reload();
      await expect(pin).toContainText('Skipped for this proof of concept · 1 thing');
      await expect(pin).toContainText('These are accepted as risks; nothing will fix them later.');
      await expect(pin).toContainText('Risk');
      await expect(pin.getByRole('button', { name: 'Pull back in' })).toHaveCount(0);
      await ctx.post(made.id, { kind: 'deferred', mode: 'two-part', bullets: [{ id: 'c', text: 'Locked follow-up' }], locked: true });
      await page.reload();
      await expect(pin).toContainText('Locked follow-up');
      await expect(pin.getByRole('button', { name: 'Pull back in' })).toHaveCount(0);
      await ctx.post(made.id, { kind: 'deferred', mode: 'two-part', bullets: [] });
      await page.reload();
      await expect(pin).toContainText('Saved for later · 0 things');
      await expect(pin).toContainText('Nothing deferred yet');
      const bullets = Array.from({ length: 4 }, (_, i) => ({ id: String(i), text: `Deferred ${i}` }));
      const ideas = Array.from({ length: 4 }, (_, i) => ({ id: String(i), text: `Idea ${i}` }));
      await ctx.post(made.id, { kind: 'idea', bullets: ideas });
      const deferred = await ctx.post(made.id, { kind: 'deferred', mode: 'two-part', bullets });
      await page.reload();
      const idea = page.locator('#pinned .card-idea');
      await expect(pin).not.toContainText('Deferred 0');
      await expect(idea).not.toContainText('Idea 0');
      await pin.getByRole('button', { name: 'Show all 4' }).click();
      await expect(pin).toContainText('Deferred 0');
      await expect(idea).not.toContainText('Idea 0');
      await expect(idea.getByRole('button', { name: 'Show all 4' })).toBeVisible();
      await ctx.post(made.id, { kind: 'retract', card: deferred.id, note: 'Changed plans' });
      await page.reload();
      const withdrawn = page.locator(`#chat #card-${deferred.id}`);
      await expect(withdrawn.locator('.answered-tag')).toContainText('Withdrawn · Changed plans');
      expect(await withdrawn.evaluate((n) => Number(getComputedStyle(n).opacity))).toBe(0.6);
      await expect(withdrawn.getByRole('button', { name: 'Pull back in' })).toHaveCount(0);
    });

    test('the header labels an Antigravity thread', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.patch(made.id, (x) => { x.provider = 'gemini'; x.cli = 'agy'; });
      await open(page, made.id);
      await expect(page.locator('#head')).toContainText('Antigravity');
    });

    test('the nav stays at the top of a long thread', { tag: '@firefox' }, async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await open(page, made.id);
      await expect(page.locator('#app-nav a', { hasText: 'Agents' })).toBeVisible();
      await page.evaluate(() => {
        const tall = document.createElement('div'); tall.style.height = '5000px'; document.body.appendChild(tall);
        window.scrollTo(0, 4000);
      });
      const box = await page.locator('#app-nav').boundingBox();
      expect(Math.abs(box.y)).toBeLessThan(2);
      await noSideScroll(page);
    });

    test('list: last written-in first (agent activity does not reorder), stubs marked, archived behind a filter', { tag: '@firefox' }, async ({ page }) => {
      const old = await ctx.make({ cli: 'claude' });
      const fresh = await ctx.make({ cli: 'claude' });
      const parent = await ctx.make({ cli: 'claude' });
      const waiting = await ctx.make({ cli: 'claude' });
      const ready = await ctx.make({ cli: 'claude' });
      const gone = await ctx.make({ cli: 'claude' });
      const opened = await ctx.make({ cli: 'claude' });
      const t = (n) => new Date(Date.now() - n * 60000).toISOString();
      await ctx.patch(old.id, (x) => { x.title = 'Old one'; x.user_at = t(50); x.updated_at = t(0); });
      await ctx.patch(fresh.id, (x) => { x.title = 'Fresh one'; x.collin_at = t(1); delete x.user_at; });
      // A long parent name: its "waiting for" badge must wrap under the stub's title, not squeeze it.
      await ctx.patch(parent.id, (x) => { x.title = 'Parent work with a long name that fills the row'; x.user_at = t(40); });
      await ctx.patch(waiting.id, (x) => {
        x.title = 'Waiting stub'; x.user_at = t(10); x.stub = true; x.sessions = [];
        x.parent = parent.id; x.waiting_on_parent = true; x.depends_on_parent = true;
      });
      await ctx.patch(ready.id, (x) => {
        x.title = 'Ready stub'; x.user_at = t(20); x.stub = true; x.sessions = []; x.ready = true;
      });
      await ctx.patch(gone.id, (x) => { x.title = 'Gone one'; x.user_at = t(5); x.archived = true; });
      // A stub someone opened: a lead runs in it, so it is no longer marked a stub.
      await ctx.patch(opened.id, (x) => {
        x.title = 'Opened stub'; x.user_at = t(30); x.stub = true; x.ready = true;
        x.parent = parent.id; x.depends_on_parent = true;
      });

      await laneVisibility('/tmp/project', 'backlog', true);
      await page.goto(`${ctx.server.url}/app/threads`);
      const titles = () => page.locator('#list li .title').allTextContents();
      await expect.poll(titles).toEqual(['Fresh one', 'Opened stub', 'Parent work with a long name that fills the row',
        'Old one', 'Waiting stub', 'Ready stub']);
      const wl = page.locator('#list li', { hasText: 'Waiting stub' });
      await expect(wl).toContainText('stub');
      await expect(wl).toContainText('waiting for Parent work');
      // At every row width the title keeps a readable width: the badges wrap below it instead.
      const narrowest = await wl.evaluate((li) => {
        const top = li.querySelector('.top'); const title = top.querySelector('.title');
        let least = Infinity;
        for (let w = 160; w <= 520; w += 8) {
          top.style.width = w + 'px';
          least = Math.min(least, title.getBoundingClientRect().width);
        }
        top.style.width = '';
        return least;
      });
      expect(narrowest).toBeGreaterThan(90);
      await expect(page.locator('#list li', { hasText: 'Opened stub' }).locator('.badge')).toHaveCount(0);
      await expect(page.locator('#list li', { hasText: 'Ready stub' })).toContainText('ready');
      await expect(page.locator('#list li', { hasText: 'Gone one' })).toHaveCount(0);
      await page.locator('#show-archived').click();
      await expect.poll(titles).toEqual(['Gone one']);
      await expect(page.locator('#list li', { hasText: 'Gone one' })).toContainText('archived');
      await expect(page.locator('#app-nav a[aria-current="page"]')).toHaveText('Threads');
      await noSideScroll(page);
    });

    test('on a phone the way back from Archived stays on screen', { tag: '@firefox' }, async ({ page }) => {
      for (let i = 0; i < 14; i += 1) {
        const made = await ctx.make({ cli: 'claude' });
        await ctx.patch(made.id, (x) => { x.title = `Archived ${i}`; x.archived = true; });
      }
      await page.setViewportSize({ width: 360, height: 640 });
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.locator('#show-archived').click();
      await expect(page.locator('#list li.row')).toHaveCount(14);
      const back = page.locator('#show-archived');
      await expect(back).toHaveText('\u2190 Back to threads');
      await expect(back).toBeInViewport();
      await back.click();
      await expect(back).toHaveText('Archived');
      await expect(page.locator('#list li', { hasText: 'Archived 0' })).toHaveCount(0);
      await noSideScroll(page);
    });

    test('lead chips follow the newest lead and link to Agents', async ({ page }) => {
      const live = await ctx.make({ cli: 'claude' });
      const ended = await ctx.make({ cli: 'claude' });
      await ctx.patch(live.id, (t) => {
        t.title = 'Live lead';
        t.sessions[0].created_at = '2026-01-01T00:00:00Z';
        t.sessions[0].live = true;
      });
      await ctx.patch(ended.id, (t) => {
        t.title = 'Ended lead';
        t.sessions[0].created_at = '2026-01-01T00:00:00Z';
        t.sessions[0].live = true;
        t.sessions.push({ ...t.sessions[0], name: 'newer-lead', created_at: '2026-02-01T00:00:00Z', live: false });
      });
      await ctx.post(live.id, { kind: 'stub', title: 'Unopened chip stub', summary: 'Later.', depends_on_parent: false });
      await laneVisibility('/tmp/project', 'backlog', true);
      const stored = await (await fetch(`${ctx.server.url}/api/threads?token=${ctx.server.token}`)).json();
      const liveName = stored.threads.find((t) => t.id === live.id).lead_name;
      const endedName = stored.threads.find((t) => t.id === ended.id).lead_name;
      expect(liveName).toBeTruthy(); expect(endedName).toBeTruthy();
      await page.setViewportSize({ width: 360, height: 844 });
      await page.goto(`${ctx.server.url}/app/threads`);
      const liveRow = page.locator(`#list li[data-id="${live.id}"]`);
      const endedRow = page.locator(`#list li[data-id="${ended.id}"]`);
      const chip = liveRow.locator('a.lead-chip');
      await expect(chip).toHaveText(liveName);
      await expect(chip).toHaveAttribute('href', `/wheelchair/app/agents?lead=${live.id}`);
      await expect(endedRow.locator('span.lead-chip')).toHaveText(endedName);
      await expect(endedRow.locator('a.lead-chip')).toHaveCount(0);
      await expect(page.locator('#list li', { hasText: 'Unopened chip stub' }).locator('.lead-chip')).toHaveCount(0);
      await expect(page.locator('#list a a')).toHaveCount(0);
      await noSideScroll(page);
      await open(page, live.id);
      await expect(page.locator('#head a.lead-chip')).toHaveText(liveName);
      await expect(page.locator('#head a.lead-chip')).toHaveAttribute('href', `/wheelchair/app/agents?lead=${live.id}`);
      await expect(page.locator('#head a', { hasText: 'Agents' })).toHaveAttribute('href', `/wheelchair/app/agents?lead=${live.id}`);
      await noSideScroll(page);
      await open(page, ended.id);
      await expect(page.locator('#head span.lead-chip')).toHaveText(endedName);
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.route('**/wheelchair/app/agents', (route) => route.fulfill({ status: 200, body: 'Agents' }));
      await page.locator(`#list li[data-id="${live.id}"] a.lead-chip`).click();
      await expect(page).toHaveURL(`${ctx.server.url}/app/agents?lead=${live.id}`);
    });

    test('list: ?new=1 goes to the New thread screen', async ({ page }) => {
      await page.goto(`${ctx.server.url}/app/threads?new=1`);
      await expect(page).toHaveURL(/\/app\/new$/);
      await expect(page.locator('#nt-project')).toBeVisible();
    });

    test('list: new thread posts and opens the thread', async ({ page }) => {
      await page.goto(`${ctx.server.url}/app/threads`);
      await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ default_project_folder: '/tmp' }),
      }));
      ctx.machine.projects = { found: [{ name: 'project', path: '/tmp/project' }] };
      await page.locator('#new-toggle').click();
      await expect(page).toHaveURL(/\/app\/new$/);
      await expect(page.locator('#nt-project option[value="/tmp/project"]')).toHaveCount(1);
      await page.locator('#nt-project').selectOption('/tmp/project');
      await expect(page.locator('#nt-cli')).toHaveCount(0);
      await page.locator('#nt-machine').selectOption('hub');
      const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/api/threads'));
      await page.locator('#nt-go').click();
      expect((await request).postDataJSON()).toMatchObject({ project: '/tmp/project', machine: 'hub' });
      await expect(page).toHaveURL(/\/app\/thread\?id=[0-9a-f]+/);
      await noSideScroll(page);
    });

    test('chat: bubbles, tool line, context lines, hidden worker turn', async ({ page }) => {
      await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool_steps: 'show' }),
      }));
      const made = await ctx.make({ cli: 'claude' });
      await ctx.transcript(made.id);
      await open(page, made.id);
      const chat = page.locator('#chat');
      await expect(chat.locator('.bubble.human', { hasText: 'Please add a dark mode.' })).toBeVisible();
      await expect(chat.locator('.bubble.assistant', { hasText: 'Looking at it now.' })).toBeVisible();
      await expect(chat.locator('details.tool summary')).toHaveText('Read');
      await expect(chat.locator('.bubble.human.card')).toHaveText(/Picked Option B/);
      await expect(chat.locator('.ctx')).toHaveText('Lead restarted');
      await expect(chat.locator('.bubble.assistant', { hasText: 'Back at work.' })).toBeVisible();
      const text = await chat.innerText();
      expect(text).not.toContain('HIDDEN-WORKER-REPLY');
      expect(text).not.toContain('ROLE-REPLY-HIDDEN');
      expect(text).not.toContain('wc:from');
      await noSideScroll(page);
    });

    test('a tool line expands to its input and result, as text', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const file = path.join(ctx.state, `${made.id}-tools.jsonl`);
      const rows = [
        { type: 'user', origin: { kind: 'human' }, message: { role: 'user', content: 'Check it.' } },
        { type: 'assistant', message: { role: 'assistant', content: [
          { type: 'tool_use', id: 'tu1', name: 'Bash', input: { command: 'echo <b>hi</b>' } }] } },
        { type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'tu1', content: 'RESULT-<i>OK</i>' }] } },
      ];
      await fs.writeFile(file, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
      await ctx.patch(made.id, (t) => { t.sessions[0].transcript_path = file; t.sessions[0].cli = 'claude'; });
      await open(page, made.id);
      await expect(page.locator('#chat .bubble.human', { hasText: 'Check it.' })).toBeVisible();
      await expect(page.locator('#chat details.tool')).toHaveCount(0);
      await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', {
        method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tool_steps: 'show' }),
      }));
      await open(page, made.id);
      const tool = page.locator('#chat details.tool');
      await expect(tool.locator('summary')).toHaveText('Bash');
      await tool.locator('summary').click();
      await expect(tool.locator('pre.tool-detail')).toContainText('echo <b>hi</b>');
      await expect(tool.locator('pre.tool-detail')).toContainText('RESULT-<i>OK</i>');
      await expect(tool.locator('b, i')).toHaveCount(0);
    });

    test('an archived thread draws a diagram read from its branch, read-only', { tag: '@firefox' }, async ({ page }) => {
      const repo = await makeTemp('wc-archived-');
      const git = (...args) => require('node:child_process').execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
      git('init', '-q', '-b', 'wc/gone');
      git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
      await fs.mkdir(path.join(repo, 'docs/plans/dark/graphs'), { recursive: true });
      const graph = JSON.parse(await fs.readFile(path.join(__dirname, 'fixtures/canonical.json'), 'utf8'));
      const file = path.join(repo, 'docs/plans/dark/graphs/flow.json');
      await fs.writeFile(file, JSON.stringify(graph));
      git('add', '-A'); git('commit', '-q', '-m', 'graph');
      const before = await fs.readFile(file, 'utf8');

      const made = await ctx.make({ cli: 'claude' });
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'How it flows' });
      await ctx.patch(made.id, (t) => { t.archived = true; t.branch = 'wc/gone'; t.slug = 'dark'; t.project = repo; });
      await open(page, made.id);
      const card = page.locator('.card-diagram');
      await expect(card).toContainText('Artifact kept on branch wc/gone');
      await expect(card.locator('a')).toHaveAttribute('href', /\/app\/picture\?thread=.*&card=/);
      await expect(card.locator('iframe.diagram')).toHaveAttribute('src', /archive=.*&file=flow\.json&dir=graphs$/);
      const frame = page.frameLocator('.card-diagram iframe.diagram');
      const box = frame.locator('svg#canvas g.node[data-id="decide"] rect.node-box');
      await expect(box).toBeVisible();
      // Dragging a box and pressing a verdict key change nothing on disk and send no write.
      const writes = [];
      page.on('request', (r) => { if (r.method() === 'PUT') writes.push(r.url()); });
      const at = await box.boundingBox();
      await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
      await page.mouse.down(); await page.mouse.move(at.x + 60, at.y + 60, { steps: 4 }); await page.mouse.up();
      await page.waitForTimeout(400);
      expect(writes).toEqual([]);
      expect(await fs.readFile(file, 'utf8')).toBe(before);
      expect(git('show', 'wc/gone:docs/plans/dark/graphs/flow.json').toString()).toBe(before);
    });

    test('an archived diagram opens a child graph from the branch, with a way back, read-only', async ({ page }) => {
      const repo = await makeTemp('wc-archived-child-');
      const git = (...args) => require('node:child_process').execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe' });
      git('init', '-q', '-b', 'wc/gone');
      git('config', 'user.email', 't@example.com'); git('config', 'user.name', 't');
      const dir = path.join(repo, 'docs/plans/dark/graphs');
      await fs.mkdir(dir, { recursive: true });
      for (const [from, to] of [['parent', 'flow'], ['child', 'child']]) {
        const g = JSON.parse(await fs.readFile(path.join(__dirname, `fixtures/${from}.json`), 'utf8'));
        await fs.writeFile(path.join(dir, `${to}.json`), JSON.stringify({ groups: [], ...g }));
      }
      git('add', '-A'); git('commit', '-q', '-m', 'graphs');
      const before = git('show', 'wc/gone:docs/plans/dark/graphs/child.json').toString();

      const made = await ctx.make({ cli: 'claude' });
      await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'How it flows' });
      await ctx.patch(made.id, (t) => { t.archived = true; t.branch = 'wc/gone'; t.slug = 'dark'; t.project = repo; });
      await open(page, made.id);
      const frame = page.frameLocator('.card-diagram iframe.diagram');
      await expect(frame.locator('svg#canvas g.node[data-id="child-box"]')).toBeVisible();

      const writes = [];
      const graphReqs = [];
      page.on('request', (r) => {
        if (r.method() === 'PUT') writes.push(r.url());
        const url = new URL(r.url());
        if (/\/artifact$/.test(url.pathname)) graphReqs.push(url.searchParams.get('dir') + '/' + url.searchParams.get('file'));
      });
      await frame.locator('svg#canvas g.node[data-id="child-box"] .open-child').first().dispatchEvent('pointerup');
      await expect(frame.locator('svg#canvas g.node[data-id="grand-box"]')).toBeVisible();
      await expect(frame.locator('svg#canvas g.node[data-id="child-box"]')).toHaveCount(0);
      expect(graphReqs).toContain('graphs/child.json');

      const crumbs = frame.locator('#breadcrumb .crumb');
      await expect(crumbs).toHaveCount(2);
      await crumbs.first().click();
      await expect(frame.locator('svg#canvas g.node[data-id="child-box"]')).toBeVisible();
      await page.waitForTimeout(400);
      expect(writes).toEqual([]);
      expect(git('show', 'wc/gone:docs/plans/dark/graphs/child.json').toString()).toBe(before);
    });

    test('message box posts and shows queued', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.patch(made.id, (t) => { t.sessions[0].turn_ended = false; });
      await open(page, made.id);
      await page.locator('#msg').fill('hello there');
      const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/threads/${made.id}/messages`));
      await page.locator('#send').click();
      expect((await request).postDataJSON()).toEqual({ text: 'hello there' });
      await expect(page.locator('#chat .bubble.pending')).toContainText('queued');
      await expect(page.locator('#queued-note')).toContainText('queued');
      await expect(page.locator('#msg')).toHaveValue('');
    });

    test('uploaded attachment reference survives failed message send and reload', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await open(page, made.id);
      await page.locator('#msg').fill('with attachment');
      await page.locator('#attachment-input').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hello file') });
      await expect(page.locator('#attachments .attachment-chip')).toContainText('note.txt');

      let uploads = 0;
      await page.route(`**/threads/${made.id}/uploads*`, route => { uploads++; return route.continue(); });
      await page.route(`**/threads/${made.id}/messages`, route => route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'send failed' }) }), { times: 1 });

      await page.locator('#send').click();
      await expect(page.locator('#error')).toContainText('send failed');
      expect(uploads).toBe(1);

      await page.reload();
      await expect(page.locator('#msg')).toHaveValue('with attachment');
      await expect(page.locator('#attachments .attachment-chip')).toContainText('note.txt');

      const msgReq = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/threads/${made.id}/messages`));
      await page.locator('#send').click();
      const body = (await msgReq).postDataJSON();
      expect(body.text).toContain('with attachment');
      expect(body.text).toMatch(/\[attached: .*note\.txt\]/);
      expect(uploads).toBe(1);
      await expect(page.locator('#msg')).toHaveValue('');
      await expect(page.locator('#attachments .attachment-chip')).toHaveCount(0);
    });

    test('queue delivery projection distinguishes activity and retries the current head', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.patch(made.id, t => {
        Object.assign(t.sessions[0], { ready: true, turn_ended: false, queue: [{ id: 'head', text: 'Keep this queued\n[attached: /tmp/123-note.txt]', source: 'user', at: new Date().toISOString() }] });
        t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
      });
      let delivery = { state: 'working' };
      await page.route((url) => isChatPoll(url, made.id), async route => {
        const { response, json: body } = await fetchUnconditionalChat(route);
        body.thread.sessions.find(s => s.role === 'lead' && s.live).delivery = delivery;
        await fulfillChatJson(route, response, body);
      });
      let requests = [];
      await page.route(`**/api/threads/${made.id}/retry-delivery`, async route => {
        requests.push(route.request().postDataJSON());
        delivery = undefined; // A resolved or stale retry returns success and the current projection.
        await route.fulfill({ json: { ok: true } });
      });
      await open(page, made.id);
      const note = page.locator('#queued-note');
      await expect(note).toContainText('lead working');
      await expect(page.locator('#working')).toBeVisible();
      await expect(page.locator('.sent-attachments.pending')).toContainText('note.txt');
      await expect(note.locator('button')).toHaveCount(0);
      delivery = { state: 'starting' }; await page.reload();
      await expect(note).toContainText('lead starting');
      delivery = { state: 'delayed' }; await page.reload();
      await expect(note).toHaveText('1 queued');
      await expect(page.locator('#working')).toBeHidden();
      await expect(note.locator('button')).toHaveCount(0);
      delivery = { state: 'delayed', retry_token: 'opaque-head-token' }; await page.reload();
      await expect(note.getByRole('button', { name: 'Retry delivery' })).toBeEnabled();
      await expect(page.locator('.bubble.pending').filter({ hasText: 'Keep this queued' }).getByRole('button', { name: 'Take back' })).toBeVisible();
      await note.getByRole('button', { name: 'Retry delivery' }).click();
      await expect.poll(() => requests.length).toBe(1);
      expect(requests[0]).toEqual({ retry_token: 'opaque-head-token' });
      await expect(note.locator('button')).toHaveCount(0);
      await expect(note).toContainText('waiting for the lead to finish its turn');
      await expect(page.locator('.bubble.pending').filter({ hasText: 'Keep this queued' })).toBeVisible();
      await expect(page.locator('.sent-attachments.pending')).toContainText('note.txt');
      await page.locator('.bubble.pending').filter({ hasText: 'Keep this queued' }).getByRole('button', { name: 'Take back' }).click();
      await expect(page.locator('#msg')).toHaveValue('Keep this queued');
      await expect(page.locator('#attachments')).toContainText('note.txt');
    });

    test('send now hands a queued message to a busy lead', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      ctx.enrollForSendNow(made.sessions[0]);
      const at = new Date().toISOString();
      await ctx.patch(made.id, (t) => {
        Object.assign(t.sessions[0], { ready: true, turn_ended: false, queue: [{ text: 'do this now', source: 'user', at }] });
        t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
      });
      await open(page, made.id);
      const bubble = page.locator('#chat .bubble.pending', { hasText: 'do this now' });
      await expect(bubble).toContainText('queued');
      const request = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(`/threads/${made.id}/send-now`));
      await bubble.locator('button.send-now').click();
      expect((await request).postDataJSON()).toEqual({ at });
      // The accepted receipt displays it as sent before transcript refresh.
      await expect(bubble).toHaveCount(0);
      await expect(page.locator('#chat .bubble.human:not(.pending)').filter({ hasText: 'do this now' })).toHaveCount(1);
      await expect(page.locator('#queued-note')).toBeHidden();
      expect(ctx.machine.sessions.get(made.sessions[0].name).submits).toEqual(['do this now']);
      await noSideScroll(page);
    });

    test('send now keeps a repeated message on screen before and after the transcript shows it', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      ctx.enrollForSendNow(made.sessions[0]);
      const file = path.join(ctx.state, `${made.id}-repeat.jsonl`);
      const row = (r) => JSON.stringify(r) + '\n';
      await fs.writeFile(file, row({ type: 'user', origin: { kind: 'human' }, timestamp: '2026-11-14T10:00:00.000Z', message: { role: 'user', content: 'yes' } }));
      const at = new Date().toISOString();
      const later = new Date(Date.now() + 1000).toISOString();
      await ctx.patch(made.id, (t) => {
        Object.assign(t.sessions[0], { transcript_path: file, cli: 'claude', ready: true, turn_ended: false,
          queue: [{ text: 'yes', source: 'user', at }, { text: 'yes', source: 'user', at: later }] });
        t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
      });
      await open(page, made.id);
      const pendingYes = page.locator('#chat .bubble.pending', { hasText: 'yes' });
      await expect(pendingYes).toHaveCount(2);
      await pendingYes.first().locator('button.send-now').click();
      const sentYes = page.locator('#chat .bubble.human:not(.pending)', { hasText: 'yes' });
      await expect(sentYes).toHaveCount(2);
      await expect(pendingYes.locator('.tag')).toHaveText(['queued']);
      await expect(page.locator('#queued-note')).toContainText('1 queued');
      await fs.appendFile(file, row({ type: 'attachment', uuid: 'input-1', timestamp: new Date().toISOString(), attachment: { type: 'queued_command', prompt: 'yes', commandMode: 'prompt', origin: { kind: 'human' } } }));
      await expect.poll(async () => {
        const { body } = await api(ctx, `/threads/${made.id}/chat`);
        return body.items.filter((item) => item.type === 'human' && item.text === 'yes' && item.session && item.submit_id).length;
      }).toBe(1);
      await expect(sentYes).toHaveCount(2);
      await expect(pendingYes).toHaveCount(1);
    });

    test('queued bubbles keep the queue order across tabs', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.patch(made.id, (t) => { Object.assign(t.sessions[0], { ready: true, turn_ended: false }); });
      await open(page, made.id);
      for (const text of ['A one', 'B two']) {
        await page.locator('#msg').fill(text);
        await page.locator('#send').click();
        await expect(page.locator('#chat .bubble.pending', { hasText: text })).toHaveCount(1);
      }
      // C arrives from another tab, so this page has no pending bubble for it.
      await ctx.patch(made.id, (t) => { t.sessions[0].queue.push({ text: 'C three', source: 'user', at: new Date().toISOString() }); t.queues = { [t.sessions[0].name]: t.sessions[0].queue }; });
      await expect(page.locator('#chat .bubble.pending')).toHaveCount(3);
      const order = await page.locator('#chat .bubble.pending').evaluateAll((els) => els.map((e) => e.firstChild.textContent));
      expect(order).toEqual(['A one', 'B two', 'C three']);
    });

    test('pinned build tasks expand, retain focus and survive replacement', { tag: '@firefox' }, async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const statuses = ['done', 'in_progress', 'pending', 'blocked'];
      const tasks = Array.from({ length: 20 }, (_, i) => ({ id: `T${i + 1}`, title: `Task ${i + 1} ${'longword'.repeat(8)}`, status: statuses[i % 4] }));
      const base = { kind: 'progress', done: 5, total: 20, machines: [], choice_waiting: false, tasks };
      await ctx.post(made.id, base); await open(page, made.id);
      const pin = page.locator('#pinned'); const toggle = pin.locator('.progress-toggle');
      const list = pin.locator('#progress-tasks-pin');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false'); await expect(list).toBeHidden();
      expect(await toggle.getAttribute('aria-controls')).toBe('progress-tasks-pin');
      const chatCard = page.locator('#chat .card-progress').first();
      const chatToggle = chatCard.locator('.progress-toggle');
      const chatListId = await chatToggle.getAttribute('aria-controls');
      expect(chatListId).toMatch(/^progress-tasks-chat-/);
      const chatList = chatCard.locator(`#${chatListId}`);
      await expect(chatToggle).toHaveAttribute('aria-expanded', 'false');
      await expect(chatList).toBeHidden();
      await chatToggle.click();
      await expect(chatToggle).toHaveAttribute('aria-expanded', 'true');
      await expect(chatList).toBeVisible();
      await expect(list).toBeHidden();
      const box = await chatToggle.boundingBox();
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize().height);
      await chatToggle.focus(); await page.keyboard.press('Enter');
      await expect(chatToggle).toBeFocused();
      await expect(chatList).toBeHidden();
      if (label === 'desktop') expect((await pin.locator('.card-progress.has-tasks').boundingBox()).height).toBeLessThanOrEqual(48);
      await toggle.click(); await expect(list).toBeVisible();
      await expect(pin.locator('.progress-task-note')).toBeVisible();
      if (label === 'desktop') expect((await pin.locator('.progress-head').boundingBox()).height).toBeLessThanOrEqual(46);
      for (let i = 0; i < 4; i++) {
        const row = list.locator('.progress-task').nth(i);
        await expect(row.locator('.progress-task-id')).toHaveText(tasks[i].id);
        await expect(row.locator('.progress-task-title')).toHaveText(tasks[i].title);
        await expect(row.locator('.progress-task-status')).toHaveText(['Done', 'In progress', 'Waiting', 'Blocked'][i]);
      }
      await pin.locator('.progress-head .progress-label').click(); await expect(list).toBeHidden();
      await toggle.focus(); await page.keyboard.press('Enter'); await expect(toggle).toBeFocused();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await page.keyboard.press('Space'); await expect(toggle).toBeFocused(); await expect(list).toBeHidden();
      await page.keyboard.press('Space'); await expect(list).toBeVisible();
      const scroll = pin.locator('.pin-list');
      await scroll.evaluate((el) => { el.scrollTop = 100; });
      const before = await scroll.evaluate((el) => el.scrollTop); expect(before).toBeGreaterThan(0);
      const updated = tasks.map((t, i) => i === 1 ? { ...t, status: 'done' } : t);
      await ctx.post(made.id, { ...base, done: 6, tasks: updated });
      await expect(pin.locator('[data-task-id="T2"] .progress-task-status')).toHaveText('Done');
      await expect(pin.locator('.progress-text')).toHaveText('6 of 20 tasks done');
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(await scroll.evaluate((el) => el.scrollTop)).toBe(before);
    });

    test('progress without eligible build tasks has no dropdown', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const base = { kind: 'progress', machines: [], choice_waiting: false };
      await ctx.post(made.id, { ...base, done: 0, total: 1 }); await open(page, made.id);
      for (const card of [null, { ...base, stage: 'review', pass: 1, phase: 'checking' }, { ...base, stage: 'verify', pass: 1, phase: 'checking' }]) {
        if (card) { await ctx.post(made.id, card); await expect(page.locator('#pinned .card-progress')).toContainText(card.stage === 'review' ? 'Reviewing' : 'Verifying'); }
        await expect(page.locator('.card-progress .progress-toggle, .card-progress .progress-tasks')).toHaveCount(0);
      }
    });

    test('phone task list fits in dark and saved light themes', async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const made = await ctx.make({ cli: 'claude' });
      const tasks = ['done', 'in_progress', 'pending', 'blocked'].map((status, i) => ({ id: `T${i + 1}`, title: 'A long task title ' + 'unbroken'.repeat(12), status }));
      await ctx.post(made.id, { kind: 'progress', done: 1, total: 4, machines: [], choice_waiting: false, tasks });
      await open(page, made.id); await page.locator('#pinned .progress-toggle').click();
      for (const mode of ['dark', 'light']) {
        await page.evaluate(async (mode) => {
          const url = '/wheelchair/api/settings/theme'; const now = await (await fetch(url)).json();
          const response = await fetch(url, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ preset: 'default', mode, accent: null, revision: now.revision }) });
          if (!response.ok) throw new Error(await response.text());
        }, mode);
        await page.reload(); await expect(page.locator('html')).toHaveAttribute('data-theme-mode', mode);
        await page.locator('#pinned .progress-toggle').click();
        const card = page.locator('#pinned .card-progress'); await expect(card.locator('.progress-tasks')).toBeVisible();
        expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true); await noSideScroll(page);
        const colors = await card.locator('.progress-task-status').evaluateAll((els) => els.map((el) => getComputedStyle(el).color));
        expect(new Set(colors).size).toBeGreaterThan(1); expect(colors.every((c) => c !== 'rgba(0, 0, 0, 0)')).toBe(true);
      }
    });

    test('progress stages render and remain pinned through remediation', async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      const made = await ctx.make({ cli: 'claude' });
      const base = { kind: 'progress', machines: [], choice_waiting: false };
      await ctx.post(made.id, { ...base, done: 2, total: 5 });
      await open(page, made.id);
      const pin = page.locator('#pinned');
      const progress = pin.locator('.card-progress');
      await expect(progress).toContainText('Building');
      await expect(progress).toContainText('tasks done');
      const review = { ...base, stage: 'review', pass: 2, phase: 'fixing', found: 5, fixed: 3, choice_waiting: true };
      await ctx.post(made.id, review);
      await expect(progress).toContainText('Reviewing plan');
      await expect(progress).toContainText('pass 2 · 5 found, 3 resolved');
      await expect(progress.locator('.segs')).toHaveCount(0);
      await expect(progress).toHaveClass(/amber/);
      expect(await pin.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
      await pin.locator('.pin-toggle').click();
      await expect(pin).toContainText('Reviewing plan · pass 2 · 5 found, 3 resolved');
      await expect(pin).not.toContainText('undefined');
      await pin.locator('.pin-toggle').click();
      await ctx.post(made.id, { ...base, stage: 'verify', pass: 1, phase: 'clean' });
      await expect(progress).toContainText('Verified');
      const fixing = { ...base, stage: 'verify', pass: 2, phase: 'fixing', found: 2, fixed: 0 };
      await ctx.post(made.id, fixing);
      await expect(progress).toContainText('2 gaps, 0 fixed');
      await ctx.post(made.id, { ...fixing, fixed: 1 });
      await expect(progress).toContainText('Verifying');
      await expect(progress).toContainText('2 gaps, 1 fixed');
    });


    test('sidebar uses canonical status without a features poll', async ({ page }) => {
      let featureRequests = 0;
      await page.route('**/api/features', async r => { featureRequests++; await r.continue(); });
      await page.route('**/api/threads?view=list', r => r.fulfill({ json: { threads: [
        { id: 'planned', title: 'Archived plan', project: '/p', machine: 'hub', archived: true, sessions: [], status: { label: 'Planning', tone: 'blue', needs_you: false, working: false } },
        { id: 'merged', title: 'Merged thread', project: '/p', machine: 'hub', sessions: [], status: { label: 'Merged', tone: 'green', needs_you: false, working: true } },
        { id: 'assistant', assistant: true, sessions: [], status: { label: null, tone: 'amber', needs_you: true, working: false } },
      ] } }));
      await page.goto(`${ctx.server.url}/app/threads`);
      await expect(page.locator('[data-id="merged"] .dotmark')).toHaveClass(/green.*working/);
      await expect(page.locator('[data-id="merged"]')).toContainText('Merged');
      await expect(page.locator('[data-id="assistant"]')).toContainText('needs you');
      await expect(page.locator('[data-id="assistant"] .dotmark')).toHaveClass(/blue/);
      await expect(page.locator('[data-id="assistant"] .dotmark')).not.toHaveClass(/amber/);
      expect(featureRequests).toBeLessThanOrEqual(1);
      featureRequests = 0;
      await page.locator('#show-archived').click();
      await expect(page.locator('[data-id="planned"]')).toContainText('Planning');
      await expect(page.locator('[data-id="planned"] .dotmark')).toHaveClass(/blue/);
      expect(featureRequests).toBe(0);
    });

    test('done removes pinned progress and updates the header status', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.post(made.id, { kind: 'progress', done: 1, total: 1, machines: [], choice_waiting: false });
      await open(page, made.id);
      await expect(page.locator('#pinned .card-progress')).toHaveCount(1);
      await ctx.patch(made.id, t => { t.branch = 't5-branch'; t.default_branch = 'main'; });
      await ctx.post(made.id, { kind: 'done', head: 'a'.repeat(40), title: 'Built', can_do: ['Use it'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1' });
      await expect(page.locator('#pinned .card-progress')).toHaveCount(0);
      await expect(page.locator('#head .status-badge')).toHaveText('Done');
    });

    test('cards: every kind renders and presses call the press route', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const id = made.id;
      await ctx.post(id, { kind: 'offer', summary: 'You want dark mode.' });
      await ctx.post(id, { kind: 'progress', done: 2, total: 5, machines: ['hub'], choice_waiting: true });
      const q = await ctx.post(id, {
        kind: 'question', fits: 'Fits the idea.', question: 'Which palette?', why: 'Simplest.',
        options: [{ id: 'a', label: 'Light', consequence: 'One theme.' },
                  { id: 'b', label: 'Dark', consequence: 'Two themes.' }],
        leaning: 'b', progress: 'decision 2 of 5',
      });
      const ap = await ctx.post(id, {
        kind: 'approval', ready: { ok: false, missing: ['Codex is signed out'] },
        objections: [{ id: 'o1', finding: 'Moves lose work', severity: 'major', reason: 'Commits happen each step.' }],
      });
      await ctx.post(id, { kind: 'needs', title: 'Sign in', body: 'Codex is signed out.', items: ['beelink'] });
      // Seed the planned follow-up before completion for this card rendering fixture.
      await ctx.post(id, { kind: 'stub', title: 'Resize fix', summary: 'Terminal resize.', depends_on_parent: true });
      await ctx.patch(id, (t) => { t.branch = null; t.default_branch = null; });
      const dn = await ctx.post(id, {
        head: 'a'.repeat(40), kind: 'done', title: 'Built and checked', can_do: ['Use it'], left_as_is: ['Resize terminal'],
        pr_url: 'https://github.com/x/y/pull/1',
      });
      await ctx.post(id, { kind: 'diagram', plan: 'dark', graph: 'flow', title: 'How it flows' });
      const ideaCard = await ctx.post(id, { kind: 'idea', bullets: [{ id: 'b1', text: 'dark mode' }] });
      await open(page, id);

      // offer, pinned at the top
      await expect(page.locator('#pinned .card-offer')).toContainText('You want dark mode.');
      await expect(page.locator('#pinned .card-progress')).toHaveCount(0);
      // question with the leaning option marked
      const qc = page.locator('.card-question');
      await expect(qc).toContainText('Which palette?');
      await expect(qc.locator('.opt.lean')).toContainText('Dark');
      await expect(qc.locator('.opt.lean')).toContainText('leaning');
      await expect(qc.locator('.opt')).toHaveCount(2);
      // needs, done, diagram, stub
      await expect(page.locator('.card-needs')).toContainText('Codex is signed out.');
      // An agent's needs card has no terminal link; a session-level one from the hub does.
      await expect(page.locator('.card-needs a', { hasText: 'Open terminal' })).toHaveCount(0);
      await ctx.patch(id, (x) => { x.cards.push({ kind: 'needs', title: 'Permission needed', body: 'x', id: 'perm-1',
        session: made.sessions[0].name, system: true, answered: false, at: new Date().toISOString() }); });
      await expect(page.locator('#card-perm-1 a', { hasText: 'Open terminal' }))
        .toHaveAttribute('href', `/wheelchair/app/terminal?name=${encodeURIComponent(made.sessions[0].name)}&thread=${encodeURIComponent(id)}`);
      const done = page.locator('.card-done');
      await expect(done.getByRole('link', { name: 'Review pull request' }))
        .toHaveAttribute('href', 'https://github.com/x/y/pull/1');
      await expect(page.locator('.card-stub')).toContainText('Resize fix');
      await expect(page.locator('.card-stub a', { hasText: 'Go to it' })).toHaveAttribute('href', /thread\?id=[0-9a-f]+/);
      const frame = page.locator('.card-diagram iframe.diagram');
      await expect(frame).toHaveCount(1);
      await expect(frame).toHaveAttribute('src', /^\/wheelchair\/\?path=.*flow\.json/);
      await expect(page.locator('.card-diagram a', { hasText: 'Open full size' })).toHaveAttribute('href', /\/app\/picture\?thread=.*&card=/);
      // Start building disabled until Ready
      await expect(page.locator('#start-building')).toBeDisabled();
      await expect(page.locator('#pinned .card-approval')).toContainText('Codex is signed out');
      await noSideScroll(page);

      const pressTo = (cardId) => {
        const pathSuffix = `/threads/${id}/cards/${cardId}/press`;
        return {
          req: page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith(pathSuffix)),
          res: page.waitForResponse((r) => r.request().method() === 'POST' && r.url().endsWith(pathSuffix)),
        };
      };
      const settlePress = async (press) => {
        const res = await press.res;
        expect(res.ok()).toBe(true);
        await page.waitForResponse((r) => r.request().method() === 'GET' && isChatPoll(r.url(), id));
        return press.req;
      };

      let press = pressTo(q.id);
      await qc.locator('.opt', { hasText: 'Light' }).click();
      expect((await settlePress(press)).postDataJSON()).toEqual({ action: 'picked', value: 'Light' });
      await expect(qc.locator('.opt').first()).toBeDisabled();
      await expect(qc.locator('.answered-tag')).toHaveText(/You picked Light/);

      press = pressTo(ap.id);
      await page.locator('#pinned').getByRole('button', { name: 'Talk about this' }).click();
      expect((await settlePress(press)).postDataJSON()).toEqual({ action: 'talk', value: 'Moves lose work' });

      // The link stays hidden until the line is hovered.
      const leftRow = page.locator('.card-done .bullet', { hasText: 'Resize terminal' });
      await expect(leftRow.getByRole('button', { name: 'Start a thread about it' })).toHaveCSS('opacity', '0');
      await leftRow.hover();
      press = pressTo(dn.id);
      await leftRow.getByRole('button', { name: 'Start a thread about it' }).click();
      expect((await settlePress(press)).postDataJSON()).toEqual({ action: 'start-thread', value: 'Resize terminal' });

      // Every can_do entry offers it too, with the same press form.
      const doRow = page.locator('.card-done .bullet', { hasText: 'Use it' });
      await doRow.hover();
      press = pressTo(dn.id);
      await doRow.getByRole('button', { name: 'Start a thread about it' }).click();
      expect((await settlePress(press)).postDataJSON()).toEqual({ action: 'start-thread', value: 'Use it' });

      press = pressTo(ideaCard.id);
      await page.locator('#pinned .card-idea').getByRole('button', { name: 'Remove' }).click();
      expect((await settlePress(press)).postDataJSON()).toEqual({ action: 'removed', value: 'dark mode' });
    });

    test('approval: Start building enabled when Ready and presses; offer press', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const ap = await ctx.post(made.id, { kind: 'approval', ready: { ok: true, missing: [] }, objections: [] });
      const off = await ctx.post(made.id, { kind: 'offer', summary: 'Plan it?' });
      await open(page, made.id);
      await expect(page.locator('#pinned .card-approval')).toContainText('Plan approved, 0 objections');
      await expect(page.locator('.approval-warnings')).toHaveCount(0);
      const btn = page.locator('#start-building');
      await expect(btn).toBeEnabled();
      let req = page.waitForRequest((r) => r.url().endsWith(`/cards/${ap.id}/press`));
      await btn.click();
      expect((await req).postDataJSON()).toEqual({ action: 'start-building' });
      // The approval response redraws the pinned cards; wait for that redraw before clicking the offer.
      await expect(page.locator('#pinned .card-approval')).toHaveCount(0);
      req = page.waitForRequest((r) => r.url().endsWith(`/cards/${off.id}/press`));
      await page.locator('#pinned').getByRole('button', { name: 'Take it into planning' }).click();
      expect((await req).postDataJSON()).toEqual({ action: 'picked', value: 'take it into planning' });
    });

    test('approval: machine warnings show as text without disabling Start building', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.post(made.id, { kind: 'approval', ready: { ok: true, missing: [] }, objections: [],
        warnings: ['Startup grew', '<b>Literal warning</b>'] });
      await open(page, made.id);
      const notice = page.locator('#pinned .approval-warnings');
      await expect(notice).toContainText('Heads-up');
      await expect(notice.locator('li')).toHaveText(['Startup grew', '<b>Literal warning</b>']);
      await expect(notice.locator('b')).toHaveCount(0);
      await expect(page.locator('#pinned #start-building')).toBeEnabled();
    });

    test('approval: Re-check button shows while not Ready', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const ap = await ctx.post(made.id, { kind: 'approval', ready: { ok: false, missing: ['x'] }, objections: [] });
      await open(page, made.id);
      const req = page.waitForRequest((r) => r.url().endsWith(`/cards/${ap.id}/press`));
      await page.locator('#pinned').getByRole('button', { name: 'Re-check' }).click();
      expect((await req).postDataJSON()).toEqual({ action: 'recheck' });
    });

    test('idea fold: newest two past three, expandable', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const bullets = ['one', 'two', 'three', 'four'].map((text, i) => ({ id: `b${i}`, text }));
      await ctx.post(made.id, { kind: 'idea', bullets });
      await open(page, made.id);
      const rows = page.locator('#pinned .card-idea .bullet');
      await expect(rows).toHaveCount(2);
      await expect(rows).toHaveText([/three/, /four/]);
      await page.locator('#pinned').getByRole('button', { name: 'Show all 4' }).click();
      await expect(rows).toHaveCount(4);
      await page.locator('#pinned').getByRole('button', { name: 'Fold' }).click();
      await expect(rows).toHaveCount(2);
      // three bullets are not folded
      const other = await ctx.make({ cli: 'claude' });
      await ctx.post(other.id, { kind: 'idea', bullets: bullets.slice(0, 3) });
      await open(page, other.id);
      await expect(page.locator('#pinned .card-idea .bullet')).toHaveCount(3);
    });

    test('stub: an addition card names the target thread; the unopened page keeps context line breaks', async ({ page }) => {
      const parent = await ctx.make({ cli: 'claude' });
      await ctx.post(parent.id, { kind: 'stub', title: 'Fix it', summary: 'First part.\n\nSecond part.', depends_on_parent: false });
      const threads = (await (await fetch(`${ctx.server.url}/api/threads?token=${ctx.server.token}`)).json()).threads;
      const stub = threads.find((x) => x.stub);
      // Seed addition cards directly: the card is what the page renders, whatever built it.
      await ctx.patch(parent.id, (t) => {
        const base = { kind: 'stub', summary: 'Also do this.', depends_on_parent: false, adds_to: stub.id, thread_id: stub.id, target_title: 'Target thread', created_at: new Date().toISOString() };
        t.cards.push({ ...base, id: 'addcard00001', title: 'Add one' });
        t.cards.push({ ...base, id: 'addcard00002', title: 'Add two', duplicate: true });
      });
      await open(page, parent.id);
      const added = page.locator('#card-addcard00001');
      await expect(added).toContainText('Added to another thread');
      await expect(added).toContainText('Target thread');
      await expect(added).toContainText('Also do this.');
      await expect(added.locator('a', { hasText: 'Go to it' })).toHaveAttribute('href', `/wheelchair/app/thread?id=${stub.id}`);
      const dup = page.locator('#card-addcard00002');
      await expect(dup).toContainText('Already a thread for this');
      await expect(dup).not.toContainText('Added to another thread');
      await open(page, stub.id);
      await expect(page.locator('#stub-open p').first()).toHaveCSS('white-space', 'pre-line');
    });

    test('stub: a dependent stub waits by itself; start now anyway opens the lead', async ({ page }) => {
      const parent = await ctx.make({ cli: 'claude' });
      await ctx.patch(parent.id, (x) => { x.title = 'Parent'; });
      await ctx.post(parent.id, { kind: 'stub', title: 'Fix it', summary: 'Do the fix.', depends_on_parent: true });
      const threads = (await (await fetch(`${ctx.server.url}/api/threads?token=${ctx.server.token}`)).json()).threads;
      const stub = threads.find((x) => x.stub);
      await open(page, stub.id);
      await expect(page.locator('#stub-open')).toContainText('Do the fix.');
      await expect(page.locator('#stub-open')).toContainText('has not merged yet');
      await expect(page.getByRole('button', { name: 'Open and start' })).toHaveCount(0);
      // No pull request on the parent yet: just the thread link.
      await expect(page.locator('#stub-open a', { hasText: 'Pull request' })).toHaveCount(0);
      await ctx.patch(parent.id, (t) => { t.branch = null; t.default_branch = null; });
      await ctx.post(parent.id, { head: 'a'.repeat(40), kind: 'done', title: 'Built', can_do: ['x'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/7' });
      await expect(page.locator('#stub-open')).toContainText('Builds on Parent, Pull request #7 (not merged yet)');
      await expect(page.locator('#stub-open a', { hasText: 'Pull request #7' })).toHaveAttribute('href', 'https://github.com/o/r/pull/7');
      await open(page, parent.id);
      await expect(page.locator('#head a', { hasText: 'Pull request #7' })).toHaveAttribute('href', 'https://github.com/o/r/pull/7');
      await open(page, stub.id);
      await page.getByRole('button', { name: 'Start now anyway' }).click();
      await expect(page.locator('#stub-open')).toBeHidden();
      await expect(page.locator('#msg')).toBeEnabled();
      await noSideScroll(page);
    });

    test('dead lead offers Restart; archive asks to confirm', { tag: '@firefox' }, async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.patch(made.id, (x) => { x.sessions[0].live = false; });
      await open(page, made.id);
      await expect(page.locator('#dead')).toContainText('The lead has stopped');
      // It sticks under the thread header, so Restart stays in sight in a long chat.
      expect(await page.locator('#dead').evaluate((n) => getComputedStyle(n).position)).toBe('sticky');
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await expect(page.getByRole('button', { name: 'Restart lead' })).toBeInViewport();
      // A refused restart says so inside the box, which is in sight, not only in the banner up top.
      await page.route(`**/threads/${made.id}/restart`, (r) => r.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: 'start refused' }) }), { times: 1 });
      await page.getByRole('button', { name: 'Restart lead' }).click();
      await expect(page.locator('#dead .dead-error')).toHaveText(/Restart failed: .*start refused/);
      await expect(page.locator('#dead .dead-error')).toBeInViewport();
      await expect(page.locator('#msg')).toBeDisabled();
      const req = page.waitForRequest((r) => r.url().endsWith(`/threads/${made.id}/restart`));
      await page.getByRole('button', { name: 'Restart lead' }).click();
      await req;
      await expect(page.locator('#dead')).toBeHidden();
      const chat = (await api(ctx, `/threads/${made.id}/chat`)).body;
      const replacement = chat.thread.sessions.find((session) => session.role === 'lead' && session.live);
      expect((await event(ctx, made.id, replacement.name, 'turn-ended')).status).toBe(202);

      await page.locator('#head-menu-toggle').click();
      await page.getByRole('button', { name: 'Archive', exact: true }).click();
      const archive = page.waitForRequest((r) => r.url().endsWith(`/threads/${made.id}/archive-confirmed`) && r.method() === 'POST');
      await page.getByRole('button', { name: 'Confirm archive' }).click();
      const request = await archive;
      const confirmation = request.postDataJSON();
      expect(confirmation.confirmation_id).toEqual(expect.any(String));
      expect(confirmation.incarnation).toEqual(expect.any(String));
      await expect(page.locator('#head .badge', { hasText: 'archived' })).toBeVisible();
      await expect(page.locator('#msg')).toBeDisabled();
    });

    test('cards sit between chat items by time and carry a linkable id', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.timedTranscript(made.id, [
        ['human', 'first message', '2030-01-01T00:00:00.000Z'],
        ['assistant', 'later reply', '2030-01-01T02:00:00.000Z'],
      ]);
      const needs = await ctx.post(made.id, { kind: 'needs', title: 'Sign in', body: 'Codex is signed out.' });
      await ctx.patch(made.id, (x) => {
        x.cards.find((c) => c.id === needs.id).at = '2030-01-01T01:00:00.000Z';
      });
      await open(page, made.id);
      const order = () => page.locator('#chat > :not(.lead-by)').evaluateAll((nodes) => nodes.map((n) => n.id || n.textContent));
      await expect.poll(order).toEqual(['first message', `card-${needs.id}`, 'later reply']);
      await expect(page.locator(`#card-${needs.id}`)).toHaveClass(/card-needs/);
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${needs.id}`);
      await expect(page.locator(`#card-${needs.id}`)).toBeVisible();
    });

    test('plan links use the slug the API returns, not a diagram card plan', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.post(made.id, { kind: 'diagram', plan: 'other-plan', graph: 'flow', title: 'Flow' });
      const wt = await makeTemp('wc-plan-links-');
      await fs.mkdir(path.join(wt, 'docs/plans/dark'), { recursive: true });
      for (const f of ['MAP', 'IDEA', 'PLAN']) await fs.writeFile(path.join(wt, 'docs/plans/dark', f + '.md'), '# ' + f);
      await ctx.patch(made.id, (x) => { x.slug = 'dark'; x.worktree = wt; });
      await open(page, made.id);
      for (const f of ['MAP', 'IDEA', 'PLAN']) {
        await expect(page.locator('#files a', { hasText: f + '.md' }).first()).toHaveAttribute(
          'href', `/wheelchair/app/doc?thread=${made.id}&file=${f}.md&slug=dark`);
      }
    });

    test('S1: a thread created with a message is titled from it in the list', async ({ page }) => {
      await ctx.make({ cli: 'claude', message: 'Add a dark mode to the settings page' });
      await page.goto(`${ctx.server.url}/app/threads`);
      await expect(page.locator('#list li .title')).toHaveText(['Add a dark mode to the settings page']);
      await expect(page.locator('#list li .title')).not.toHaveText('project');
    });

    const QUESTION = {
      kind: 'question', fits: 'Fits the idea.', question: 'Is IDEA.md right?', why: 'Simplest.',
      options: [{ id: 'a', label: 'Yes, that is it', consequence: 'Plan next.' },
                { id: 'b', label: 'Not quite', consequence: 'Revise it.' }],
      leaning: 'a',
    };

    test('S2: a question with doc links to the in-app page; one without has no link', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.patch(made.id, (x) => { x.slug = 'dark'; x.worktree = '/tmp/wt-dark'; });
      const withDoc = await ctx.post(made.id, { ...QUESTION, doc: 'IDEA.md' });
      const without = await ctx.post(made.id, { ...QUESTION, question: 'Another one?' });
      await open(page, made.id);
      const link = page.locator(`#card-${withDoc.id} a`, { hasText: 'Open IDEA.md' });
      await expect(link).toHaveAttribute('href', `/wheelchair/app/doc?thread=${made.id}&file=IDEA.md&slug=dark`);
      await expect(page.locator(`#card-${without.id}`)).toContainText('Another one?');
      await expect(page.locator(`#card-${without.id} a`)).toHaveCount(0);
    });

    test('S2: the link appears when the slug becomes known, without a reload', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const q = await ctx.post(made.id, { ...QUESTION, doc: 'IDEA.md' });
      await open(page, made.id);
      await expect(page.locator(`#card-${q.id}`)).toContainText('Is IDEA.md right?');
      await expect(page.locator(`#card-${q.id} a`)).toHaveCount(0);
      await ctx.patch(made.id, (x) => { x.slug = 'dark'; x.worktree = '/tmp/wt-dark'; });
      await expect(page.locator(`#card-${q.id} a`, { hasText: 'Open IDEA.md' })).toHaveAttribute(
        'href', `/wheelchair/app/doc?thread=${made.id}&file=IDEA.md&slug=dark`);
    });

    test('withdrawn cards leave pins and show disabled controls in the conversation', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const q = await ctx.post(made.id, QUESTION);
      const offer = await ctx.post(made.id, { kind: 'offer', summary: 'A feature.' });
      const approval = await ctx.post(made.id, { kind: 'approval', ready: { ok: false, missing: ['x'] },
        objections: [{ id: 'o', finding: 'A concern', severity: 'major', reason: 'Discussed' }] });
      await ctx.patch(made.id, (x) => { x.pinned.approval = x.cards.find((c) => c.id === approval.id); });
      await open(page, made.id);
      await expect(page.locator(`#pinned #card-${approval.id}`)).toBeVisible();
      await page.locator('#pinned .pin-toggle').click();
      await expect(page.locator('#pinned .pin-bar')).toContainText('Plan approved: needs you');
      await page.locator('#pinned .pin-toggle').click();
      await ctx.patch(made.id, (x) => {
        for (const id of [q.id, offer.id, approval.id]) {
          const c = x.cards.find((card) => card.id === id);
          Object.assign(c, { answered: true, retracted_at: new Date().toISOString(), retracted_by: 'lead', retracted_note: 'No longer needed' });
        }
        delete x.pinned.offer; delete x.pinned.approval;
      });
      for (const id of [q.id, offer.id, approval.id]) {
        const card = page.locator(`#chat #card-${id}`);
        await expect(card.locator('.answered-tag')).toContainText('Withdrawn · No longer needed');
        expect(await card.evaluate((n) => Number(getComputedStyle(n).opacity))).toBe(0.6);
        await expect(card.locator('button:enabled, textarea:enabled')).toHaveCount(0);
      }
      await expect(page.locator(`#pinned #card-${approval.id}`)).toHaveCount(0);
    });

    test('a withdrawn approval that was ready has Start building disabled', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const approval = await ctx.post(made.id, { kind: 'approval', ready: { ok: true, missing: [] }, objections: [] });
      await ctx.patch(made.id, (x) => {
        const c = x.cards.find((card) => card.id === approval.id);
        Object.assign(c, { answered: true, retracted_at: new Date().toISOString(), retracted_by: 'lead', retracted_note: 'Talking first' });
        delete x.pinned.approval;
      });
      await open(page, made.id);
      const card = page.locator(`#chat #card-${approval.id}`);
      await expect(card.locator('.answered-tag')).toContainText('Withdrawn · Talking first');
      await expect(card.locator('#start-building')).toBeDisabled();
    });

    test('S4: pressing an option says what was picked and marks it', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const q = await ctx.post(made.id, QUESTION);
      await open(page, made.id);
      const card = page.locator(`#card-${q.id}`);
      await card.locator('button.opt', { hasText: 'Not quite' }).click();
      await expect(card.locator('.answered-tag')).toHaveText(/You picked Not quite/);
      await expect(card.locator('.answered-tag')).not.toContainText('Answered');
      await expect(card.locator('button.opt.picked')).toHaveCount(1);
      await expect(card.locator('button.opt.picked')).toContainText('Not quite');
      await expect(card.locator('button.opt.picked svg')).toHaveCount(1);
      await expect(card.locator('button.opt:not(.picked) svg')).toHaveCount(0);
      await expect(card.locator('button.opt').first()).toBeDisabled();
    });

    test('S4: a double tap sends one press, and a card answered elsewhere shows answered with no error', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const q = await ctx.post(made.id, QUESTION);
      const stale = await ctx.post(made.id, { ...QUESTION, question: 'Answered in another tab?' });
      await open(page, made.id);
      const presses = [];
      page.on('request', (r) => { if (r.url().includes(`/cards/${q.id}/press`)) presses.push(r); });
      const card = page.locator(`#card-${q.id}`);
      await card.locator('button.opt', { hasText: 'Not quite' }).dblclick();
      await expect(card.locator('.answered-tag')).toHaveText(/You picked Not quite/);
      expect(presses).toHaveLength(1);

      const other = page.locator(`#card-${stale.id}`);
      await expect(other.locator('button.opt').first()).toBeEnabled();
      await ctx.patch(made.id, (x) => {
        const c = x.cards.find((c) => c.id === stale.id);
        c.answered = true; c.answered_action = 'picked'; c.answered_value = 'Not quite';
      });
      const res = page.waitForResponse((r) => r.url().includes(`/cards/${stale.id}/press`));
      await other.locator('button.opt').first().click();
      expect((await res).status()).toBe(422);
      await expect(other.locator('.answered-tag')).toHaveText(/You picked Not quite/);
      await expect(other.locator('button.opt').first()).toBeDisabled();
      await expect(other).not.toContainText('already answered');
    });

    test('S4: an answer in his own words is sent, closes the card and is shown', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const q = await ctx.post(made.id, QUESTION);
      await open(page, made.id);
      const card = page.locator(`#card-${q.id}`);
      const send = card.locator('.own-words button');
      await expect(send).toBeDisabled();
      await card.locator('.own-words textarea').fill('Yes, but keep the old name');
      const req = page.waitForRequest((r) => r.url().includes(`/cards/${q.id}/press`));
      await send.click();
      expect((await req).postDataJSON()).toEqual({ action: 'answered', value: 'Yes, but keep the old name' });
      await expect(card.locator('.answered-tag')).toHaveText(/You answered: Yes, but keep the old name/);
      await expect(card.locator('.own-words')).toHaveCount(0);
      await expect(card.locator('button.opt.picked')).toHaveCount(0);
      await expect(card.locator('button.opt').first()).toBeDisabled();
    });

    test('S4: a redraw while typing keeps the draft, focus and caret', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const q = await ctx.post(made.id, QUESTION);
      await open(page, made.id);
      const box = page.locator(`#card-${q.id} .own-words textarea`);
      await box.fill('keep the old name please');
      await box.evaluate((n) => { n.setSelectionRange(4, 9, 'backward'); n.dispatchEvent(new KeyboardEvent('keyup')); });
      const before = await box.elementHandle();
      await ctx.post(made.id, { ...QUESTION, question: 'Another one?' });
      // The chat now updates in place: the unchanged card keeps its node, so the textarea is never replaced.
      await expect(page.locator('#chat .card-question')).toHaveCount(2);
      expect(await before.evaluate((n) => n.isConnected)).toBe(true);
      await expect(box).toBeFocused();
      await expect(box).toHaveValue('keep the old name please');
      expect(await box.evaluate((n) => [n.selectionStart, n.selectionEnd, n.selectionDirection])).toEqual([4, 9, 'backward']);
    });

    test('S4: an answered card with no stored value keeps the generic tag; an unmatched value is shown bare', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const old = await ctx.post(made.id, QUESTION);
      const odd = await ctx.post(made.id, { ...QUESTION, question: 'Odd one?' });
      await ctx.patch(made.id, (x) => {
        x.cards.find((c) => c.id === old.id).answered = true;
        const c = x.cards.find((c) => c.id === odd.id);
        c.answered = true; c.answered_action = 'picked'; c.answered_value = 'something else';
      });
      await open(page, made.id);
      await expect(page.locator(`#card-${old.id} .answered-tag`)).toHaveText(/Answered/);
      await expect(page.locator(`#card-${odd.id} .answered-tag`)).toHaveText(/You picked something else/);
      await expect(page.locator(`#card-${odd.id} button.opt.picked`)).toHaveCount(0);
    });

    test('S4: a question the lead resolved shows Answered in chat and the note, dimmed', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const q = await ctx.post(made.id, QUESTION);
      await ctx.post(made.id, { kind: 'resolve', card: q.id, note: 'He wants the dark one.' });
      await open(page, made.id);
      const card = page.locator(`#card-${q.id}`);
      await expect(card.locator('.answered-tag')).toContainText('Answered in chat');
      await expect(card.locator('.answered-tag')).toContainText('He wants the dark one.');
      await expect(card.locator('button.opt').first()).toBeDisabled();
      await expect(card.locator('button.opt.picked')).toHaveCount(0);
      expect(await card.evaluate((n) => Number(getComputedStyle(n).opacity))).toBeLessThan(1);
    });

    test('S5: the offer has two buttons; Keep talking first presses its value and says so', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const off = await ctx.post(made.id, { kind: 'offer', summary: 'You want dark mode.' });
      await open(page, made.id);
      let card = page.locator('#pinned .card-offer');
      await expect(card.getByRole('button', { name: 'Take it into planning' })).toBeEnabled();
      const keep = card.getByRole('button', { name: 'Keep talking first' });
      const req = page.waitForRequest((r) => r.url().endsWith(`/cards/${off.id}/press`));
      await keep.click();
      expect((await req).postDataJSON()).toEqual({ action: 'picked', value: 'keep talking first' });
      // A pressed offer leaves the pin and stays in the conversation.
      await expect(page.locator('#pinned .card-offer')).toHaveCount(0);
      card = page.locator('#chat .card-offer');
      await expect(card.locator('.answered-tag')).toHaveText(/You picked Keep talking first/);
      await expect(card.getByRole('button', { name: 'Take it into planning' })).toBeDisabled();
      await expect(card.getByRole('button', { name: 'Keep talking first' })).toBeDisabled();
      await expect(card.locator('button.picked')).toHaveText(/Keep talking first/);
    });

    test('S4: a pressed offer marks Take it into planning', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      await ctx.post(made.id, { kind: 'offer', summary: 'You want dark mode.' });
      await open(page, made.id);
      let card = page.locator('#pinned .card-offer');
      await card.getByRole('button', { name: 'Take it into planning' }).click();
      await expect(page.locator('#pinned .card-offer')).toHaveCount(0);
      card = page.locator('#chat .card-offer');
      await expect(card.locator('.answered-tag')).toHaveText(/You picked Take it into planning/);
      await expect(card.locator('button.picked')).toHaveText(/Take it into planning/);
    });

    test('pinned cards stay under the header in a long thread and fold to one line', { tag: '@firefox' }, async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const start = Date.parse('2030-01-01T00:00:00.000Z');
      await ctx.timedTranscript(made.id, Array.from({ length: 60 }, (_, i) =>
        [i % 2 ? 'assistant' : 'human', 'line ' + i + ' ' + 'words '.repeat(20), new Date(start + i * 60000).toISOString()]));
      await ctx.post(made.id, { kind: 'idea', bullets: [{ id: 'b1', text: 'dark mode' }] });
      await open(page, made.id);
      const pinned = page.locator('#pinned');
      await expect(pinned.locator('.card-idea')).toContainText('dark mode');
      await expect(page.locator('#chat .bubble', { hasText: 'line 59' })).toBeVisible();
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      // Scrolled to the bottom, the strip still sits just below the header, in view.
      await expect.poll(async () => {
        const head = await page.locator('#head').boundingBox();
        const pin = await pinned.boundingBox();
        return Math.abs(pin.y - (head.y + head.height)) <= 1 && pin.y >= 0;
      }).toBe(true);
      // Hide folds it to a one-line summary; the choice survives a reload.
      await pinned.getByRole('button', { name: 'Hide' }).click();
      await expect(pinned.locator('.card-idea')).toHaveCount(0);
      await expect(pinned.locator('.pin-bar')).toContainText('Your idea · 1 thing');
      await page.reload();
      await expect(pinned.locator('.pin-bar')).toContainText('Your idea · 1 thing');
      await expect(pinned.locator('.card-idea')).toHaveCount(0);
      await pinned.getByRole('button', { name: 'Show' }).click();
      await expect(pinned.locator('.card-idea')).toContainText('dark mode');
      await noSideScroll(page);
    });

    test('plan document links open the in-app document page', async ({ page }) => {
      const made = await ctx.make({ cli: 'claude' });
      const wt = await makeTemp('wc-plan-docs-');
      await fs.mkdir(path.join(wt, 'docs/plans/dark'), { recursive: true });
      await fs.writeFile(path.join(wt, 'docs/plans/dark/PLAN.md'), '# plan');
      await ctx.patch(made.id, (x) => { x.slug = 'dark'; x.worktree = wt; });
      await open(page, made.id);
      const plan = page.locator('#files a', { hasText: 'PLAN.md' }).first();
      await expect(plan).toHaveAttribute('href', `/wheelchair/app/doc?thread=${made.id}&file=PLAN.md&slug=dark`);
      // Only the documents that exist are listed.
      await expect(page.locator('#files a', { hasText: 'MAP' })).toHaveCount(0);
      await expect(page.locator('#files a', { hasText: 'IDEA' })).toHaveCount(0);
    });
  });
}

test('round divider shows the previous shipment and pull request', async ({ page }) => {
  await signIn(page, ctx);
  const made = await ctx.make({ cli: 'claude' });
  await ctx.patch(made.id, (t) => onto(t, finishedRound()));
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const card = page.locator('#chat .card-round');
  await expect(card).toContainText('Round 2: Second round');
  await expect(card.locator('summary')).toContainText('Round 1: First round · Shipped · PR #1 ↗');
  await card.locator('summary').click();
  await expect(card.getByRole('link', { name: 'Pull request #1 ↗' })).toHaveAttribute('href', 'https://github.com/example/repo/pull/1');
});

for (const [label, viewport] of [['phone', { width: 390, height: 844 }], ['desktop', { width: 1280, height: 800 }]]) {
  test(`the round divider and its earlier round span the chat on ${label}`, { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize(viewport); await signIn(page, ctx);
    const made = await ctx.make({ cli: 'claude' });
    await ctx.patch(made.id, (t) => onto(t, finishedRound()));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const chat = page.locator('#chat'), divider = chat.locator('.round-divider');
    await expect(divider).toHaveText('Round 2: Second round');
    const width = async (box) => (await box.boundingBox()).width;
    expect(await width(divider)).toBeCloseTo(await width(chat), 0);
    expect(await width(chat.locator('.round-reminder'))).toBeCloseTo(await width(chat), 0);
    // A line on each side of the name.
    for (const side of ['::before', '::after']) {
      const line = await divider.evaluate((el, name) => { const css = getComputedStyle(el, name); return [css.content, parseFloat(css.width), css.height, css.backgroundColor]; }, side);
      expect(line[0]).toBe('""'); expect(line[1]).toBeGreaterThan(20); expect(line[2]).toBe('1px'); expect(line[3]).not.toBe('rgba(0, 0, 0, 0)');
    }
  });
}

test.describe('verification gap dropdown', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  const gaps = ['fixing', 'fixed', 'rare', 'deferred', 'waiting', 'left'].map((outcome, i) => ({ id: i === 0 ? 'constructor' : `G${i}`, summary: `Summary ${i}`, detail: i ? `Detail ${i}` : 'line one\n<b>x</b>', outcome }));
  const base = { kind: 'progress', stage: 'verify', pass: 1, phase: 'fixing', found: 6, fixed: 1, machines: [], choice_waiting: false, gaps };
  const open = (page, id) => page.goto(`${ctx.server.url}/app/thread?id=${id}`);

  test('pinned verification gaps and checker wording expand independently', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' }); await ctx.post(made.id, base); await open(page, made.id);
    const pin = page.locator('#pinned'); const toggle = pin.locator('.progress-toggle'); const list = pin.locator('#progress-gaps-pin');
    await expect(toggle).toHaveAttribute('aria-controls', 'progress-gaps-pin'); await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle.locator('svg')).toHaveCount(1); expect(await toggle.textContent()).not.toMatch(/[▸▾›→]/);
    await toggle.click(); await expect(list).toBeVisible();
    await expect(list.locator('.progress-gap-summary')).toHaveText(gaps.map(g => g.summary));
    await expect(list.locator('.progress-gap-status')).toHaveText(['Being fixed', 'Fixed', 'Set aside as too rare', 'Saved for later', 'Waiting on you', 'Left as is']);
    const buttons = list.locator('.progress-gap-disclosure'); const first = buttons.first();
    await expect(first.locator('svg')).toHaveCount(1); expect(await first.textContent()).not.toMatch(/[▸▾›→]/);
    await expect(first).toHaveAttribute('aria-expanded', 'false'); await expect(first).toHaveText('Show checker’s wording'); await first.click();
    await expect(first).toHaveAttribute('aria-expanded', 'true'); await expect(first).toHaveText('Hide checker’s wording');
    const detailId = await first.getAttribute('aria-controls'); const detail = pin.locator('#' + detailId);
    await expect(detail).toHaveText('line one\n<b>x</b>'); await expect(detail.locator('b')).toHaveCount(0);
    await expect(buttons.nth(1)).toHaveAttribute('aria-expanded', 'false');
    await toggle.click(); await expect(list).toBeHidden(); await toggle.click(); await expect(detail).toBeVisible();
    await toggle.click();
    const chat = page.locator('#chat .card-progress').first(); await expect(chat.locator('.progress-toggle')).toHaveAttribute('aria-expanded', 'false');
    await chat.locator('.progress-toggle').click(); await expect(chat.locator('.progress-gap-disclosure').first()).toHaveAttribute('aria-expanded', 'false');
  });

  test('earlier verification pass keeps its own expandable chat list', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' }); const first = await ctx.post(made.id, base); await open(page, made.id);
    await expect(page.locator('[id^="progress-gaps-"]')).toHaveCount(14);
    const initialIds = await page.locator('[id^="progress-gaps-"]').evaluateAll(els => els.map(el => el.id)); expect(new Set(initialIds).size).toBe(initialIds.length);
    await ctx.post(made.id, { kind: 'progress', stage: 'verify', pass: 2, phase: 'checking', machines: [], choice_waiting: false });
    await expect(page.locator('#pinned .progress-text')).toContainText('attempt 2');
    const old = page.locator(`#chat #card-${first.id}`); await expect(old).toBeVisible(); await old.locator('.progress-toggle').click();
    await expect(old.locator('.progress-gap-summary')).toHaveText(gaps.map(g => g.summary));
    const ids = await page.locator('[id^="progress-gaps-"]').evaluateAll(els => els.map(el => el.id)); expect(new Set(ids).size).toBe(ids.length);
  });

  test('verification without gaps and review have no gap toggle', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    await ctx.post(made.id, { kind: 'progress', stage: 'verify', pass: 1, phase: 'fixing', found: 1, fixed: 0, machines: [], choice_waiting: false }); await open(page, made.id);
    await expect(page.locator('#pinned .card-progress')).toContainText('Verifying'); await expect(page.locator('.card-progress .progress-toggle')).toHaveCount(0);
    await ctx.post(made.id, { kind: 'progress', stage: 'review', pass: 1, phase: 'checking', machines: [], choice_waiting: false });
    await expect(page.locator('#pinned .card-progress')).toContainText('Reviewing'); await expect(page.locator('.card-progress .progress-toggle')).toHaveCount(0);
  });

  test('phone verification gap detail fits without horizontal overflow', { tag: '@firefox' }, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 }); const made = await ctx.make({ cli: 'claude' });
    await ctx.post(made.id, { ...base, gaps: gaps.map((g, i) => i ? g : { ...g, detail: 'longtoken'.repeat(100) }) }); await open(page, made.id);
    const pin = page.locator('#pinned'); await pin.locator('.progress-toggle').click(); await pin.locator('.progress-gap-disclosure').first().click();
    await expect(pin.locator('.progress-gap-detail').first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await pin.locator('.card-progress').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  });
});

test.describe('working indicator', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });

  test('dots show under the chat and the list dot pulses while the lead is mid-turn', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const setTurn = (ended) => ctx.patch(made.id, (x) => {
      for (const s of x.sessions) if (s.role === 'lead') { s.live = true; s.ready = true; s.turn_ended = ended; }
    });
    await setTurn(false);
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#working')).toBeVisible();
    await expect(page.locator('#working-label')).toHaveText(/ is working$/);
    await ctx.patch(made.id, (x) => { x.lead_name = 'Juniper'; });
    await expect(page.locator('#working-label')).toHaveText('Juniper is working');
    await expect(page.locator(`#list li[data-id="${made.id}"] .dotmark.working`)).toHaveCount(1);
    await setTurn(true);
    await expect(page.locator('#working')).toBeHidden({ timeout: 10000 });
  });
});

test.describe('sign-in waiting line', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('shows Waiting for sign-in while waiting_for_sign_in is true and restores refill line when cleared', async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'gpt' });
    const refillAt = new Date(Date.now() + 3600_000).toISOString();
    await ctx.patch(made.id, (t) => {
      t.sessions = [{
        name: 'wc-wait-lead',
        role: 'lead',
        live: true,
        status: 'waiting',
        provider: 'gpt',
        waiting_provider: 'gpt',
        waiting_until: refillAt,
        created_at: new Date().toISOString(),
      }];
      t.cards.push({
        id: 'sign-in-literal-label',
        kind: 'needs',
        title: 'Sign in to GPT',
        body: 'Sign in to Team *Backup* on office machine.',
        blocker_type: 'sign_in',
        at: new Date().toISOString(),
        answered: false,
      });
    });

    let waitingForSignIn = true;
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response, json: body } = await fetchUnconditionalChat(route);
      if (body.thread && Array.isArray(body.thread.sessions)) {
        for (const s of body.thread.sessions) {
          if (s.role === 'lead' && s.status === 'waiting') s.waiting_for_sign_in = waitingForSignIn;
        }
      }
      await fulfillChatJson(route, response, body);
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const signInCard = page.locator('.card-needs').filter({ hasText: 'Sign in to GPT' });
    await expect(signInCard.locator('.md > p')).toHaveText('Sign in to Team *Backup* on office machine.');
    const waitEl = page.locator('#lead-wait');
    await expect(waitEl).toBeVisible();
    await expect(waitEl).toHaveText('Waiting for sign-in');
    await page.screenshot({ path: testInfo.outputPath('thread-waiting-for-sign-in.png') });

    waitingForSignIn = false;
    await expect(waitEl).toContainText('Waiting for GPT to refill, about ', { timeout: 10000 });

    await ctx.patch(made.id, (t) => {
      t.sessions[0].status = 'running';
      delete t.sessions[0].waiting_until;
    });
    await expect(waitEl).toBeHidden({ timeout: 10000 });
  });

  test('Antigravity displays real quota resets separately from background retries', async ({ page }) => {
    const made = await ctx.make({ cli: 'agy' });
    const retryAt = new Date(Date.now() + 3600_000).toISOString();
    const resetAt = new Date(Date.now() + 7200_000).toISOString();
    await ctx.patch(made.id, (thread) => {
      thread.sessions = [{
        name: 'wc-quota-wait-lead',
        role: 'lead', live: true, status: 'waiting', provider: 'gemini',
        waiting_provider: 'gemini', waiting_quota_pool: 'gemini',
        waiting_until: retryAt, waiting_blocked_until: null,
        waiting_reason: 'Antigravity quota reset is unknown',
        created_at: new Date().toISOString(),
      }];
    });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const wait = page.locator('#lead-wait');
    await expect(wait).toHaveText('Antigravity quota reset is unknown.');

    await ctx.patch(made.id, (thread) => { thread.sessions[0].waiting_retry_at = retryAt; });
    await expect(wait).toContainText('Retrying about');
    await expect(wait).not.toContainText('refill');

    await ctx.patch(made.id, (thread) => { thread.sessions[0].waiting_blocked_until = resetAt; });
    await expect(wait).toContainText('Waiting for Antigravity to refill, about');
    await expect(wait).not.toContainText('Retrying');
  });
});

test.describe('threads sidebar controls', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  const openList = page => page.goto(`${ctx.server.url}/app/threads`);
  const group = (page, name) => page.locator('.group-header').filter({ has: page.locator('.group-name', { hasText: name }) });
  const make = (project, title) => ctx.make({ project: `/tmp/${project}`, title, cli: 'claude' });
  const stage = (id, status) => ctx.patch(id, t => { t.slug = `plan-${id}`; t.last_status = status; });

  test('1: project collapse preserves focus, attention and state', async ({ page }) => {
    const { api } = require('./helpers/app');
    expect((await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } })).status).toBe(200);
    const a = await make('proj-alpha', 'Alpha one');
    const b = await make('proj-alpha', 'Alpha two');
    await make('proj-beta', 'Beta one');
    await ctx.post(a.id, { kind: 'needs', title: 'Decision', body: 'Choose.' });
    await openList(page);
    const alpha = group(page, 'proj-alpha');
    await expect(alpha.locator('.group-toggle')).toBeVisible();
    await expect(page.locator('.lead-row')).toHaveCount(2);
    await alpha.locator('.group-toggle').click();
    await expect(alpha.locator('.group-toggle')).toBeFocused();
    await expect(alpha.locator('.group-count')).toHaveText('2');
    await expect(alpha.locator('.group-needs')).toHaveAttribute('aria-label', 'Needs you');
    await expect(alpha.locator('.group-needs')).toHaveClass(/amber/);
    await expect(page.locator(`[data-id="${a.id}"], [data-id="${b.id}"]`)).toHaveCount(0);
    await expect(page.locator('.lead-row')).toHaveCount(1);
    await page.reload();
    await expect(alpha.locator('.group-toggle')).toHaveAttribute('aria-expanded', 'false');
    await alpha.locator('.group-toggle').click();
    await expect(page.locator(`[data-id="${a.id}"], [data-id="${b.id}"]`)).toHaveCount(2);
    await expect(page.locator('.lead-row')).toHaveCount(2);
    await expect(alpha.locator('.group-count, .group-needs')).toHaveCount(0);
  });

  test('2: project collapse and sort synchronize across tabs', async ({ page, context }) => {
    await make('proj-alpha', 'Alpha');
    await openList(page);
    const other = await context.newPage();
    try {
      await signIn(other, ctx); await openList(other);
      await expect(group(other, 'proj-alpha').locator('.group-toggle')).toHaveAttribute('aria-expanded', 'true');
      await group(page, 'proj-alpha').locator('.group-toggle').click();
      await expect(group(other, 'proj-alpha').locator('.group-toggle')).toHaveAttribute('aria-expanded', 'false');
      await page.locator('#list-sort').selectOption('project');
      await expect(other.locator('#list-sort')).toHaveValue('project');
    } finally { await other.close(); }
  });

  test('3: search filters visible text and temporarily expands projects', async ({ page }) => {
    const a = await make('proj-alpha', 'Orchid task');
    const b = await make('proj-alpha', 'Cedar task');
    const c = await make('proj-beta', 'Remote task');
    await stage(a.id, 'verifying'); await stage(b.id, 'ready-for-review');
    const d = await make('proj-alpha', 'Birch task');
    await stage(d.id, 'approved');
    await ctx.post(b.id, { kind: 'needs', title: 'Decision', body: 'Choose.' });
    await ctx.patch(c.id, t => { t.package_of = 'missing'; t.package_of_info = { title: 'Remote package' }; });
    await openList(page);
    await expect(page.locator(`#list [data-id="${d.id}"] .sub`)).toContainText('Ready to build');
    await expect(page.locator(`#list [data-id="${b.id}"] .sub`)).toContainText('Review');
    const toggle = group(page, 'proj-alpha').locator('.group-toggle');
    await toggle.click();
    const search = page.locator('#list-search');
    await search.fill('proj-alpha');
    await expect(toggle).toBeDisabled(); await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`[data-id="${a.id}"], [data-id="${b.id}"], [data-id="${d.id}"]`)).toHaveCount(3);
    for (const [query, id] of [['Orchid', a.id], ['verifying', a.id], ['reviewing', b.id], ['ready to build', d.id], ['needs you', b.id], ['on another machine', c.id], ['proj-alpha verifying', a.id]]) {
      await search.fill(query);
      await expect(page.locator('#list li.row:not(.lead-row)')).toHaveCount(1);
      await expect(page.locator(`#list [data-id="${id}"]`)).toBeVisible();
    }
    await search.fill('nothing matches this');
    await expect(page.locator('#empty')).toHaveText('No matching threads.');
    await expect(page.locator('#empty')).toBeVisible();
    await page.locator('#list-search-clear').click();
    await expect(search).toHaveValue(''); await expect(search).toBeFocused();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await search.fill('Orchid'); await search.press('Escape');
    await expect(search).toHaveValue(''); await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  });

  test('4: package searches use displayed member status and archived coordinator state', async ({ page }) => {
    const parent = await make('packages', 'Coordinator');
    const merged = await make('packages', 'Finished part');
    const idea = await make('packages', 'New part');
    const archivedPart = await make('packages', 'Archived part');
    await stage(merged.id, 'verifying'); await stage(idea.id, 'idea');
    await ctx.post(archivedPart.id, { kind: 'needs', title: 'Stale ask', body: 'Already archived.' });
    await ctx.patch(merged.id, t => {
      const pr_url = 'https://github.com/owner/repo/pull/1';
      t.package_of = parent.id;
      t.package_item = 'a';
      t.cards.push({ id: 'accepted-done', kind: 'done', pr_url, at: '2026-01-01T00:00:00Z' });
      t.merge_noticed_url = pr_url;
    });
    await ctx.patch(idea.id, t => { t.package_of = parent.id; t.package_item = 'b'; });
    await ctx.patch(archivedPart.id, t => { t.package_of = parent.id; t.package_item = 'd'; t.archived = true; });
    await ctx.patch(parent.id, t => { t.package = { items: [
      { id: 'a', title: 'Finished part', needs: [], thread: merged.id },
      { id: 'b', title: 'New part', needs: [], thread: idea.id },
      { id: 'c', title: 'Far part', needs: [], thread: 'remote-id' },
      { id: 'd', title: 'Archived part', needs: [], thread: archivedPart.id },
    ] }; });
    const old = await make('old', 'Past coordinator');
    const oldMember = await make('old', 'Past member');
    await ctx.patch(oldMember.id, t => { t.package_of = old.id; t.package_item = 'a'; t.archived = true; });
    await ctx.patch(old.id, t => { t.archived = true; t.package = { items: [{ id: 'a', title: 'Past member', needs: [], thread: oldMember.id }, { id: 'b', title: 'Past unopened', needs: [], thread: null }] }; });
    await openList(page);
    await page.locator('.package-toggle').click();
    const saved = await page.evaluate(() => localStorage.getItem('wheelchair.collapsedPackages'));
    const search = page.locator('#list-search');
    for (const [query, title] of [['merged', 'Finished part'], ['idea', 'New part'], ['on another machine', 'Far part']]) {
      await search.fill(query);
      const toggle = page.locator('.package-toggle');
      await expect(toggle).toHaveText('▾'); await expect(toggle).toHaveAttribute('aria-expanded', 'true'); await expect(toggle).toBeDisabled();
      await expect(page.locator('.package-member')).toHaveCount(1);
      await expect(page.locator('.package-member')).toContainText(title);
    }
    await search.fill('verifying'); await expect(page.locator('.package-member')).toHaveCount(0);
    await search.fill('needs you'); await expect(page.locator('.package-member')).toHaveCount(0);
    await page.locator('#list-search-clear').click();
    await expect(page.locator('.package-toggle')).toHaveAttribute('aria-expanded', 'false');
    expect(await page.evaluate(() => localStorage.getItem('wheelchair.collapsedPackages'))).toBe(saved);
    const projectToggle = group(page, 'packages').locator('.group-toggle');
    await projectToggle.click();
    await expect(group(page, 'packages').locator('.group-needs')).toHaveCount(0);
    await projectToggle.click();
    await page.locator('#show-archived').click(); await search.fill('archived');
    await expect(page.locator('.package-group')).toContainText('Past coordinator');
    await expect(page.locator('.package-member')).toHaveCount(2);
    await expect(page.locator('.package-member')).toContainText(['Past member', 'Past unopened']);
  });

  test('5: polling preserves search value and focus', async ({ page }) => {
    await make('project', 'Poll target'); await openList(page);
    await expect(page.locator('#list .title', { hasText: 'Poll target' })).toBeVisible();
    const search = page.locator('#list-search'); await search.fill('Poll');
    await make('project', 'Poll refreshed');
    await expect(page.locator('#list .title', { hasText: 'Poll refreshed' })).toBeVisible({ timeout: 15000 });
    await expect(search).toHaveValue('Poll'); await expect(search).toBeFocused();
  });

  test('6: project order stays fixed while row sort changes and persists', async ({ page }) => {
    const a = await make('alpha', 'Alpha older user');
    const b = await make('alpha', 'Alpha newer user');
    const c = await make('Zulu', 'Zulu thread');
    for (const [id, user, created] of [[a.id, 2, 4], [b.id, 3, 1], [c.id, 4, 2]]) {
      await ctx.patch(id, t => { t.user_at = `2026-01-0${user}T00:00:00Z`; t.created_at = `2026-01-0${created}T00:00:00Z`; });
    }
    await openList(page);
    const names = page.locator('.group-name'); const titles = page.locator('#list li.row .title');
    await expect(page.locator('#list-sort')).toHaveValue('user');
    await expect(names).toHaveText(['alpha', 'Zulu']);
    await expect(titles).toHaveText(['Alpha newer user', 'Alpha older user', 'Zulu thread']);
    await page.locator('#list-sort').selectOption('created');
    await expect(names).toHaveText(['alpha', 'Zulu']);
    await expect(titles).toHaveText(['Alpha older user', 'Alpha newer user', 'Zulu thread']);
    await page.locator('#list-sort').selectOption('project');
    await expect(names).toHaveText(['alpha', 'Zulu']);
    await expect(titles).toHaveText(['Alpha newer user', 'Alpha older user', 'Zulu thread']);
    await page.reload(); await expect(page.locator('#list-sort')).toHaveValue('project');
    await expect(names).toHaveText(['alpha', 'Zulu']);
  });

  test('working threads rise within their own project only in the normal active view', async ({ page }) => {
    const working = await make('zulu', 'Working thread');
    const newer = await make('zulu', 'Newer thread');
    const newest = await make('alpha', 'Newest thread');
    for (const [index, thread] of [working, newer, newest].entries()) {
      await ctx.patch(thread.id, t => {
        t.user_at = t.created_at = `2026-01-0${index + 1}T00:00:00Z`;
        const lead = t.sessions.find(s => s.role === 'lead');
        Object.assign(lead, { live: true, ready: true, turn_ended: thread !== working });
      });
    }
    await openList(page);
    const titles = page.locator('#list li.row .title');
    await expect(titles).toHaveText(['Newest thread', 'Working thread', 'Newer thread']);
    await page.locator('#list-sort').selectOption('created');
    await expect(titles).toHaveText(['Newest thread', 'Newer thread', 'Working thread']);
    await page.locator('#list-sort').selectOption('user');
    await expect(titles).toHaveText(['Newest thread', 'Working thread', 'Newer thread']);
    await ctx.patch(working.id, t => { t.sessions.find(s => s.role === 'lead').turn_ended = true; });
    await expect(titles).toHaveText(['Newest thread', 'Newer thread', 'Working thread'], { timeout: 15000 });
  });

  test('7: controls follow desktop sidebar collapse and fit mobile', async ({ page }) => {
    const t = await make('project', 'Thread');
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(`${ctx.server.url}/app/thread?id=${t.id}`);
    await expect(page.locator('#list-controls')).toBeVisible();
    await page.locator('.col-edge-list').hover();
    await page.locator('#list-collapse').click(); await expect(page.locator('#list-controls')).toBeHidden();
    await page.locator('.col-edge-list').hover();
    await page.locator('#list-collapse').click(); await expect(page.locator('#list-controls')).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 }); await openList(page);
    await expect(page.locator('#list-controls')).toBeVisible();
    await page.locator('#list-search').fill('Thread'); await expect(page.locator(`#list [data-id="${t.id}"]`)).toBeVisible();
    await noSideScroll(page);
  });
});

test.describe('board lane visibility in threads', () => {
  const project = '/tmp/lane-project';
  const make = title => ctx.make({ project, title, cli: 'claude' });
  const openList = page => page.goto(`${ctx.server.url}/app/threads`);
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });

  test('default hidden lanes omit threads, stubs, and empty project leads', async ({ page }) => {
    await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    const backlog = await make('Backlog thread'); const someday = await make('Someday thread');
    const stub = await make('Backlog stub');
    await ctx.patch(stub.id, t => { t.stub = true; t.sessions = []; });
    await place(project, backlog.id, 'backlog'); await place(project, someday.id, 'someday');
    await openList(page);
    await expect(page.locator('.group-header, .lead-row, #list li.row')).toHaveCount(0);
    await expect(page.locator('#empty')).toHaveText('No threads in shown priority groups.');
  });

  test('started threads and packages sort above newer unopened Up next stubs', async ({ page }) => {
    const working = await make('Working work');
    const idle = await make('Idle work');
    const parent = await make('Package work');
    const member = await make('Package member');
    const stub = await make('Up next stub');
    for (const [index, thread] of [working, parent, member, idle, stub].entries()) {
      await ctx.patch(thread.id, t => {
        t.user_at = t.created_at = `2026-01-0${index + 1}T00:00:00Z`;
        Object.assign(t.sessions[0], { live: true, ready: true, turn_ended: thread !== working });
      });
    }
    await ctx.patch(idle.id, t => { t.stub = true; }); // Opened stubs have session history.
    await ctx.patch(member.id, t => { t.package_of = parent.id; t.package_item = 'a'; });
    await ctx.patch(parent.id, t => {
      t.package = { items: [{ id: 'a', title: 'Package member', needs: [], thread: member.id }] };
    });
    await ctx.patch(stub.id, t => { t.stub = true; t.sessions = []; });
    await place(project, stub.id, 'up_next');

    await openList(page);
    const titles = page.locator('#list :is(.row:not(.package-member), .package-header) .title');
    await expect(titles).toHaveText(['Working work', 'Idle work', 'Package work', 'Up next stub']);
    await expect(page.locator('.package-member .title')).toHaveText('Package member');
    await page.locator('#list-sort').selectOption('created');
    await expect(titles).toHaveText(['Idle work', 'Package work', 'Working work', 'Up next stub']);
    await page.locator('#list-sort').selectOption('project');
    await expect(titles).toHaveText(['Idle work', 'Package work', 'Working work', 'Up next stub']);
  });

  test('lane toggles show backlog and someday and hide active', async ({ page }) => {
    const a = await make('Active'); const b = await make('Backlog'); const c = await make('Someday');
    await place(project, b.id, 'backlog'); await place(project, c.id, 'someday');
    await laneVisibility(project, 'backlog', true); await laneVisibility(project, 'someday', true); await laneVisibility(project, 'active', false);
    await openList(page);
    await expect(page.locator(`[data-id="${a.id}"]`)).toHaveCount(0);
    await expect(page.locator(`[data-id="${b.id}"], [data-id="${c.id}"]`)).toHaveCount(2);
  });

  test('needs you keeps hidden threads and their package visible', async ({ page }) => {
    const direct = await make('Needs attention'); const parent = await make('Package'); const member = await make('Member');
    await ctx.post(direct.id, { kind: 'needs', title: 'Decision', body: 'Choose.' });
    await ctx.post(member.id, { kind: 'needs', title: 'Decision', body: 'Choose.' });
    await ctx.patch(member.id, t => { t.package_of = parent.id; t.package_item = 'a'; });
    await ctx.patch(parent.id, t => { t.package = { items: [{ id: 'a', title: 'Member', needs: [], thread: member.id }] }; });
    await place(project, direct.id, 'backlog'); await place(project, parent.id, 'backlog');
    await openList(page);
    await expect(page.locator(`[data-id="${direct.id}"]`)).toBeVisible();
    await expect(page.locator('.package-group')).toContainText('Package');
    await expect(page.locator('.package-member')).toContainText('Member');
  });

  test('needs you project lead retains collapsed section and suppresses empty state', async ({ page }) => {
    await api(ctx, '/settings/preferences', { method: 'PUT', body: { project_leads: 'on' } });
    const t = await make('Hidden'); await place(project, t.id, 'backlog');
    const lead = await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: project } });
    expect(lead.status).toBe(200);
    await ctx.patch(lead.body.thread, t => { t.cards.push({ id: 'ask', kind: 'needs', title: 'Decision', body: 'Choose.', at: new Date().toISOString(), answered: false }); });
    await openList(page);
    await expect(page.locator('.lead-row')).toBeVisible(); await expect(page.locator('#empty')).toBeHidden();
    await page.locator('.group-toggle').click();
    await expect(page.locator('.group-needs')).toHaveClass(/amber/); await expect(page.locator('.lead-row')).toHaveCount(0);
    await page.reload(); await expect(page.locator('.group-toggle')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('.group-needs')).toBeVisible(); await expect(page.locator('#empty')).toBeHidden();
    await page.locator('.group-toggle').click(); await expect(page.locator('.lead-row')).toBeVisible();
  });

  test('search and archived view ignore lane visibility', async ({ page }) => {
    const hidden = await make('Hidden searchable'); const archived = await make('Archived hidden');
    await place(project, hidden.id, 'backlog'); await place(project, archived.id, 'backlog');
    await ctx.patch(archived.id, t => { t.archived = true; });
    await openList(page); await page.locator('#list-search').fill('searchable');
    await expect(page.locator(`[data-id="${hidden.id}"]`)).toBeVisible();
    await page.locator('#list-search-clear').click(); await page.locator('#show-archived').click();
    await expect(page.locator(`[data-id="${archived.id}"]`)).toBeVisible();
  });

  test('sidebar retains currently open thread in unchecked lane', async ({ page }) => {
    const t = await make('Current hidden'); await place(project, t.id, 'backlog');
    await page.goto(`${ctx.server.url}/app/thread?id=${t.id}`);
    await expect(page.locator(`#list [data-id="${t.id}"]`)).toBeVisible();
  });

  test('empty message distinguishes filtered threads from no open threads', async ({ page }) => {
    await openList(page); await expect(page.locator('#empty')).toHaveText('No threads yet.');
    const t = await make('Hidden'); await place(project, t.id, 'backlog'); await page.reload();
    await expect(page.locator('#empty')).toHaveText('No threads in shown priority groups.');
    await ctx.patch(t.id, x => { x.archived = true; }); await page.reload();
    await expect(page.locator('#empty')).toHaveText('No threads yet.');
  });

  test('pinned assistant row keeps a blue dot beside its amber needs you badge while lead and thread rows stay amber', async ({ page }) => {
    expect((await api(ctx, '/settings/preferences', { method: 'PUT', body: { assistant: 'on', project_leads: 'on' } })).status).toBe(200);
    const assistant = await api(ctx, '/assistant');
    expect(assistant.status).toBe(200);
    const assistantId = assistant.body.thread;
    expect(assistantId).toBeTruthy();
    const now = new Date().toISOString();
    await ctx.patch(assistantId, t => {
      t.cards.push(
        { id: 'ask-1', kind: 'needs', title: 'Decision one', body: 'Choose.', at: now, answered: false },
        { id: 'ask-2', kind: 'needs', title: 'Decision two', body: 'Choose again.', at: now, answered: false },
      );
    });
    const ordinary = await make('Needs thread');
    await ctx.post(ordinary.id, { kind: 'needs', title: 'Thread ask', body: 'Choose.' });
    const lead = await api(ctx, '/project-leads', { method: 'POST', body: { machine: 'hub', path: project } });
    expect(lead.status).toBe(200);
    await ctx.patch(lead.body.thread, t => {
      t.cards.push({ id: 'lead-ask', kind: 'needs', title: 'Lead ask', body: 'Choose.', at: now, answered: false });
    });

    await openList(page);
    const assistantRow = page.locator(`.assistant-row[data-id="${assistantId}"]`);
    await expect(assistantRow).toBeVisible();
    await expect(assistantRow.locator('.dotmark')).toHaveClass(/blue/);
    await expect(assistantRow.locator('.dotmark')).not.toHaveClass(/amber/);
    await expect(assistantRow.locator('.badge.warn')).toHaveText('2 needs you');

    const leadRow = page.locator(`.lead-row[data-id="${lead.body.thread}"]`);
    await expect(leadRow).toBeVisible();
    await expect(leadRow.locator('.dotmark')).toHaveClass(/amber/);
    await expect(leadRow.locator('.badge.warn')).toHaveText('1 needs you');

    await expect(page.locator(`[data-id="${ordinary.id}"] .dotmark`)).toHaveClass(/amber/);

    await page.locator('#list-search').fill('needs you');
    await expect(assistantRow).toBeVisible();
    await expect(assistantRow.locator('.dotmark')).toHaveClass(/blue/);
    await expect(assistantRow.locator('.badge.warn')).toHaveText('2 needs you');
  });

  test('thread queue hold suppresses stopped control, holds composer/Send now, and restores stopped control when settled', async ({ page }) => {
    const t = await make('Restart hold');
    const leadSession = { name: 'lead-hold', role: 'lead', live: false, ready: true, queue: [{ text: 'Queued before restart', at: new Date().toISOString(), source: 'user' }] };
    await ctx.patch(t.id, x => {
      x.sessions = [leadSession];
    });
    let restartPending = true;
    let restartCanQueue = true;
    let sendNowBlocked = true;
    await page.route((url) => isChatPoll(url, t.id), async route => {
      const { response, json: body } = await fetchUnconditionalChat(route);
      body.thread.restart_pending = restartPending;
      body.thread.restart_can_queue = restartCanQueue;
      body.thread.restart_send_now_blocked = sendNowBlocked;
      if (restartPending) body.queued = 1;
      await fulfillChatJson(route, response, body);
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${t.id}`);
    await expect(page.locator('#dead')).toBeHidden();
    await expect(page.locator('#queued-note')).toHaveText('1 queued: waiting for the restarted lead');
    await expect(page.locator('#msg')).toBeEnabled();
    await expect(page.locator('#msg')).toHaveAttribute('placeholder', 'Message will queue until the new lead is ready');
    await expect(page.locator('.bubble.human.pending .send-now')).toHaveCount(0);

    // Even if a replacement lead is live, restart_send_now_blocked keeps Send now hidden until fresh context receipt.
    await ctx.patch(t.id, x => {
      x.sessions[0].live = true;
    });
    restartPending = false;
    restartCanQueue = false;
    sendNowBlocked = true;
    await page.reload();
    await expect(page.locator('.bubble.human.pending .send-now')).toHaveCount(0);

    sendNowBlocked = false;
    await page.reload();
    await expect(page.locator('.bubble.human.pending .send-now')).toHaveCount(1);

    // Failed settlement with no live lead restores the stopped recovery panel (#dead).
    await ctx.patch(t.id, x => {
      x.sessions[0].live = false;
    });
    await page.reload();
    await expect(page.locator('#dead')).toBeVisible();
    await expect(page.locator('#msg')).toBeDisabled();
    await expect(page.locator('#msg')).toHaveAttribute('placeholder', 'No live lead');
  });
});

test.describe('follow-up scope disclosure', () => {
  test.beforeEach(async ({ page }) => { await signIn(page, ctx); });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
  // Captures for the mockup comparison go to $T4_CAPTURE_DIR when it is set.
  const shot = async (page, name) => { if (process.env.T4_CAPTURE_DIR) await page.screenshot({ path: path.join(process.env.T4_CAPTURE_DIR, `${test.info().project.name}-${name}.png`) }); };
  const phone = { kind: 'question', question: 'Should archive and handoff ship with comparison groups, or follow later?', fits: 'Choose what this thread should cover.', why: 'Splitting lets chat ship sooner.', options: [{ id: 'a', label: 'Keep it together', consequence: 'Ship comparison groups in build and verification chat, archive and handoff together.' }, { id: 'b', label: 'Split it off', consequence: 'Ship groups in build and verification chat first. Handle archive and handoff in a follow-up.' }], leaning: 'b' };
  const desktop = { kind: 'question', question: 'Open the archive and handoff follow-up you chose?', fits: 'You chose to split this work. Confirm whether to open the follow-up.', why: 'This completes the split you chose and keeps this thread focused on groups in build and verification chat.', options: [{ id: 'a', label: 'Open follow-up', consequence: 'Open a follow-up to carry comparison groups through archive and handoff.' }, { id: 'b', label: 'Leave it', consequence: 'Keep the current plan together and leave the follow-up unopened.' }], leaning: 'a' };
  const brief = 'Carry grouped Built | Mockup reports through archive and handoff. Build on the comparison group feature in branch wc/d1ba1ff177aa and docs/plans/comparison-groups/PLAN.md. Use the Archive and handoff section and the comparison decisions and findings in its Review Rounds. Preserve published evidence, account for submitted groups before closing, and recover interrupted operations without losing available files or changing the current thread state. Cover Archive and Advance on a thread already handed off, an interrupted Archive after files moved, trusted local media retention, and portable committed mockups on the receiving machine. Keep the approved comparison view, report status, task acceptance and verification decisions.';
  const scope = (option, extra = {}) => ({ option, kind: 'open', title: 'Keep comparison groups through archive and handoff', summary: brief, depends_on_parent: true, commits: [], group: 'd7bba438', reuse: null, ...extra });
  async function seed(id, base, extra = {}) {
    const q = await ctx.post(id, base);
    await ctx.patch(id, t => Object.assign(t.cards.find(c => c.id === q.id), extra));
    return q.id;
  }
  test('1, 3, 4: phone keyboard disclosure, exact accessible text and redraw', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const made = await ctx.make({ cli: 'claude' }); const id = await seed(made.id, phone, { follow_up_scope: scope('b') });
    let presses = 0; page.on('request', r => { if (r.url().endsWith(`/cards/${id}/press`)) presses++; });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const card = page.locator(`#card-${id}`), details = card.locator('details.follow-up-scope'), control = details.locator('summary');
    await expect(details).not.toHaveAttribute('open'); await expect(card.locator('.cons')).toHaveCount(2);
    await expect(card.getByRole('textbox', { name: 'Answer in your own words' })).toBeVisible();
    await expect(control).toHaveText('View exact follow-up scope');
    await shot(page, 'phone-closed');
    await control.focus(); await page.keyboard.press('Enter'); await expect(details).toHaveAttribute('open', '');
    await expect(details.getByText(brief, { exact: true })).toBeVisible();
    await expect(details.locator('.follow-up-scope-body > p')).toHaveText(brief);
    await expect(details.locator('dt')).toHaveText(['Dependency', 'Group']);
    await shot(page, 'phone-open');
    await page.keyboard.press('Space'); await expect(details).not.toHaveAttribute('open');
    await control.click(); await expect(details).toHaveAttribute('open', '');
    await ctx.patch(made.id, t => { t.cards.find(c => c.id === id).fits = 'Updated'; });
    await expect(card.locator('.fits').first()).toHaveText('Updated', { timeout: 15000 });
    await expect(details).toHaveAttribute('open', ''); expect(presses).toBe(0); await noSideScroll(page);
    await page.reload(); await expect(card.locator('details.follow-up-scope')).toBeVisible();
    await expect(card.locator('details.follow-up-scope')).toHaveAttribute('open', '');
     await expect(card.getByText(brief, { exact: true })).toBeVisible(); expect(presses).toBe(0);
  });
  test('2: desktop active choices and separately answered confirmation keep the scope', async ({ page }) => {
    await page.setViewportSize({ width: 1024, height: 768 });
    const made = await ctx.make({ cli: 'claude' });
    const active = await seed(made.id, desktop, { follow_up_scope: scope('a') });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`); const live = page.locator(`#card-${active}`);
    await expect(live.locator('.opt').first()).toBeEnabled(); await expect(live.locator('.opt').nth(1)).toBeEnabled();
    await expect(live.locator('details.follow-up-scope')).not.toHaveAttribute('open');
    await shot(page, 'desktop-active');
    await ctx.patch(made.id, t => Object.assign(t.cards.find(c => c.id === active), { answered: true, answered_action: 'picked', answered_value: 'Open follow-up' }));
    await expect(live.locator('.opt').first()).toBeDisabled({ timeout: 15000 }); await expect(live.locator('.answered-tag')).toContainText('Open follow-up');
    await shot(page, 'desktop-answered');
    const control = live.locator('summary'); await control.focus(); await page.keyboard.press('Enter');
    await expect(live.getByRole('heading', { name: scope('a').title })).toBeVisible(); await expect(live.getByText(brief, { exact: true })).toBeVisible();
    await expect(live.getByText('Dependency', { exact: true })).toBeVisible(); await expect(live.getByText('d7bba438', { exact: true })).toBeVisible();
    await expect(live.locator('.answered-tag')).toBeVisible();
  });
  test('5 and 6: scoped and plain choices and own words submit separately', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const ids = []; for (const scoped of [true, true, false, false]) ids.push(await seed(made.id, phone, scoped ? { follow_up_scope: scope('b') } : {}));
    const presses = []; page.on('request', r => { if (r.method() === 'POST' && ids.some(id => r.url().endsWith(`/cards/${id}/press`))) presses.push(r); });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    for (let i = 0; i < ids.length; i++) {
      const card = page.locator(`#card-${ids[i]}`);
      if (i < 2) await card.locator('summary').click(); else await expect(card.locator('details')).toHaveCount(0);
      const req = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith(`/cards/${ids[i]}/press`));
      if (i % 2 === 0) await card.locator('[data-option="b"]').click();
      else { await card.getByRole('textbox', { name: 'Answer in your own words' }).fill('My answer'); await card.getByRole('button', { name: /send/i }).click(); }
      expect((await req).postDataJSON()).toEqual(i % 2 === 0 ? { action: 'picked', value: 'Split it off' } : { action: 'answered', value: 'My answer' });
      expect(presses.filter(r => r.url().endsWith(`/cards/${ids[i]}/press`))).toHaveLength(1);
    }
  });
  test('7: add, prose and repeat reuse text, plus long unbroken text wraps', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const made = await ctx.make({ cli: 'claude' });
    const add = await seed(made.id, phone, { follow_up_scope: { option: 'b', kind: 'add', target_title: 'Destination', summary: 'Exact addition' } });
    const prose = await seed(made.id, phone, { follow_up_scope: { option: 'b', kind: 'prose', summary: 'Full prose brief' } });
    const existing = await seed(made.id, phone, { follow_up_scope: scope('b', { reuse: 'existing' }) });
    const conditional = await seed(made.id, phone, { follow_up_scope: scope('b', { reuse: 'conditional', commits: ['abc1234'] }) });
    const wide = await seed(made.id, phone, { follow_up_scope: scope('b', { summary: 'x'.repeat(300) }) });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator(`#card-${existing} .follow-up-reuse`)).toHaveText('The app will reuse the follow-up that already exists, in its current place.');
    await expect(page.locator(`#card-${conditional} .follow-up-reuse`)).toBeVisible();
    for (const id of [add, prose, existing, conditional, wide]) await page.locator(`#card-${id} summary`).click();
    await expect(page.locator(`#card-${add} summary`)).toHaveText('View exact text to add');
    await expect(page.locator(`#card-${add}`)).toContainText('Adds to: Destination'); await expect(page.locator(`#card-${add}`)).toContainText('Exact addition');
    await expect(page.locator(`#card-${prose} summary`)).toHaveText('View full follow-up brief');
    await expect(page.locator(`#card-${prose}`)).toContainText('Full prose brief');
    await expect(page.locator(`#card-${existing}`)).toContainText('The app will reuse the follow-up that already exists, in its current place.');
    await expect(page.locator(`#card-${existing}`)).toContainText('Group (original scope)');
    await expect(page.locator(`#card-${conditional}`)).toContainText("Approving opens this follow-up if it doesn't exist yet, and reuses it if another approval opens it first.");
    await expect(page.locator(`#card-${conditional}`)).toContainText('abc1234');
    await noSideScroll(page);
  });
  test('10: short copy and legacy scopes set the up-front consequence', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const short = await seed(made.id, phone, { follow_up_scope: scope('b', { short: 'Open it later.' }) });
    const legacyNoShort = await seed(made.id, phone, { follow_up_scope: { option: 'b', kind: 'prose', summary: 'Original long consequence text', legacy: true } });
    const legacyShort = await seed(made.id, phone, { follow_up_scope: { option: 'b', kind: 'prose', summary: 'Original long consequence text', legacy: true, short: 'Brief head.' } });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const cons = (id) => page.locator(`#card-${id} [data-option="b"] .cons`);
    await expect(cons(short)).toHaveText('Open it later.'); await expect(cons(legacyShort)).toHaveText('Brief head.');
    await expect(cons(legacyNoShort)).toHaveText(''); await expect(page.locator(`#card-${legacyNoShort} [data-option="b"]`)).toContainText('Split it off');
    await expect(page.locator(`#card-${legacyNoShort} [data-option="a"] .cons`)).toHaveText(phone.options[0].consequence);
    await page.locator(`#card-${legacyNoShort} summary`).click(); await expect(page.locator(`#card-${legacyNoShort}`).getByText('Original long consequence text', { exact: true })).toBeVisible();
  });
  test('9: an invalid or unusable scope shows no disclosure and leaves the choices alone', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const bad = [
      { option: 'zzz', kind: 'prose', summary: 'Wrong option' }, { option: 'b', kind: 'prose', summary: '   ' }, { option: 'b', kind: 'mystery', summary: 'Unknown kind' },
      { option: 'b', kind: 'open', title: 'No summary' }, { option: 'b', kind: 'add', summary: 'No target' }, 'not an object', scope('b', { reuse: 'sometimes' }), scope('b', { commits: 'abc' }), scope('b', { depends_on_parent: 'yes', short: 'must not replace' }),
    ];
    const ids = []; for (const s of bad) ids.push(await seed(made.id, phone, { follow_up_scope: s }));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    for (const id of ids) { const card = page.locator(`#card-${id}`); await expect(card.locator('.opt')).toHaveCount(2); await expect(card.locator('[data-option="b"] .cons')).toHaveText(phone.options[1].consequence); await expect(card.locator('details')).toHaveCount(0); await expect(card.getByRole('textbox', { name: 'Answer in your own words' })).toBeVisible(); }
  });
});

test('chat opens the reported draft, relative, canonical, and Codex links', async ({ page }) => {
  await signIn(page, ctx);
  const owner = await ctx.make({ cli: 'claude' });
  const targetId = '6797facb6cb2';
  expect(owner.id).not.toBe(targetId);
  const targetSlug = 'thread-' + targetId;
  const checkout = '/home/collin/.local/state/wheelchair/worktrees/wheelchair/wc/' + targetId;
  const trace = checkout + '/docs/plans/' + targetSlug + '/PLAN.md';
  const repo = await makeTemp('reported-plan-');
  const git = (...args) => execFileSync('git', ['-C', repo, ...args]);
  git('init', '-q', '-b', 'draft');
  const targetDir = path.join(repo, 'docs/plans', targetSlug);
  await fs.mkdir(targetDir, { recursive: true });
  await fs.writeFile(path.join(targetDir, 'PLAN.md'), '# Reported draft\n');
  git('add', '.');
  git('-c', 'user.name=fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'Save draft');
  await fs.writeFile(path.join(ctx.state, 'threads', targetId + '.json'), JSON.stringify({
    id: targetId, title: 'Reported thread', machine: 'hub', project: repo, worktree: checkout,
    branch: 'draft', slug: targetSlug, archived: true, cards: [], sessions: [],
  }));

  const own = await makeTemp('chat-plan-');
  const ownDir = path.join(own, 'docs/plans/owner-plan');
  await fs.mkdir(ownDir, { recursive: true });
  await fs.writeFile(path.join(ownDir, 'PLAN.md'), '# Conversation plan\n');
  await fs.writeFile(path.join(ownDir, 'IDEA.md'), '# Conversation idea\n');
  await ctx.patch(owner.id, t => { t.worktree = own; t.slug = 'owner-plan'; });
  const canonical = '/wheelchair/app/doc?thread=' + owner.id + '&file=IDEA.md';
  const invalid = 'docs/plans/../plans/owner-plan/PLAN.md';
  const externalHref = `${ctx.server.url}/whoami?q=docs/plans/owner-plan/PLAN.md`;
  const links = [
    `[draft plan](${trace})`,
    '[relative plan](./docs/plans/owner-plan/PLAN.md)',
    `[canonical idea](${canonical})`,
    `[Codex location](${trace}:42)`,
    `[unavailable plan](${invalid})`,
    `[external site](${externalHref})`,
  ];
  await ctx.timedTranscript(owner.id, [
    ['human', 'Show me the plans.', '2026-01-01T00:00:00.000Z'],
    ['assistant', links.join('\n'), '2026-01-01T00:01:00.000Z'],
  ]);

  const conversation = `${ctx.server.url}/app/thread?id=${owner.id}`;
  await page.goto(conversation);
  const link = name => page.locator('#chat').getByRole('link', { name, exact: true });
  for (const [label, id, file, heading] of [
    ['draft plan', targetId, 'PLAN.md', 'Reported draft'],
    ['relative plan', owner.id, 'PLAN.md', 'Conversation plan'],
    ['canonical idea', owner.id, 'IDEA.md', 'Conversation idea'],
    ['Codex location', targetId, 'PLAN.md', 'Reported draft'],
  ]) {
    if (label === 'canonical idea') await expect(link(label)).toHaveAttribute('href', canonical);
    await link(label).click();
    await expect(page).toHaveURL(`${ctx.server.url}/app/doc?thread=${id}&file=${file}${label === 'canonical idea' ? '' : `&slug=${id === owner.id ? 'owner-plan' : targetSlug}`}`);
    await expect(page.locator('#content h1')).toHaveText(heading);
    await page.goBack();
    await expect(page).toHaveURL(conversation);
  }

  const external = link('external site');
  await expect(external).toHaveAttribute('href', externalHref);
  await expect(external).toHaveAttribute('target', '_blank');
  const [externalTab] = await Promise.all([page.waitForEvent('popup'), external.click()]);
  await expect(externalTab).toHaveURL(externalHref);
  await externalTab.close();
  const resolution = page.waitForResponse(res => new URL(res.url()).pathname.endsWith('/doc-link'));
  await link('unavailable plan').click();
  const rejected = await resolution;
  expect(new URL(rejected.url()).searchParams.get('path')).toBe(invalid);
  expect(rejected.status()).toBe(404);
  await expect(page.locator('#message')).toHaveText('This document is unavailable.');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeHidden();
  await expect(page.getByRole('link', { name: 'Download' })).toBeHidden();
  await expect(page.getByRole('link', { name: /Back to the thread/ })).toHaveAttribute('href', '/wheelchair/app/thread?id=' + owner.id);
});
