'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
const entry = (text, extra = {}) => ({ id: 'queued-' + Math.random().toString(36).slice(2), text, source: 'user', at: new Date().toISOString(), ...extra });
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => { await page.unrouteAll({ behavior: 'ignoreErrors' }); });
async function open(page, entries) {
  const made = await ctx.make({ cli: 'claude' });
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  await ctx.patch(made.id, t => {
    Object.assign(t.sessions[0], { transcript_path: file, cli: 'claude', ready: true, turn_ended: false, queue: entries });
    t.queues = { [t.sessions[0].name]: entries };
  });
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
  await expect(page.locator('#chat .human.pending')).toHaveCount(entries.length);
  return made;
}
const filesText = 'Keep these\n\n[attached: /uploads/123-photo.png]\n[attached: /uploads/456-notes.txt]';

test('take back appends to the draft and survives reload', async ({ page }) => {
  const made = await open(page, [entry('queued text')]);
  await page.locator('#msg').fill('existing draft');
  await page.locator('.take-back').click();
  await expect(page.locator('#chat .pending')).toHaveCount(0);
  await expect(page.locator('#msg')).toHaveValue('existing draft\n\nqueued text');
  expect(await page.evaluate(() => Object.values(localStorage).includes('existing draft\n\nqueued text'))).toBe(true);
  await page.reload();
  await expect(page.locator('#msg')).toHaveValue('existing draft\n\nqueued text');
  await expect(page.locator('#chat .pending')).toHaveCount(0);
});

test('restored attachment chips persist and resend without upload', async ({ page }) => {
  const made = await open(page, [entry(filesText)]);
  let uploads = 0;
  page.on('request', r => { if (r.method() === 'POST' && r.url().includes('/uploads')) uploads++; });
  await page.locator('.take-back').click();
  await expect(page.locator('.attachment-chip')).toHaveCount(2);
  await expect(page.locator('.attachment-thumb')).toHaveCount(1);
  const key = 'wc-draft-files:thread:' + made.id;
  expect(JSON.parse(await page.evaluate(k => localStorage.getItem(k), key)).map(x => x.path)).toEqual(['/uploads/123-photo.png', '/uploads/456-notes.txt']);
  await page.reload();
  await expect(page.locator('.attachment-chip')).toHaveCount(2);
  const sent = page.waitForRequest(r => r.method() === 'POST' && r.url().endsWith('/messages'));
  await page.locator('#send').click();
  expect((await sent).postDataJSON().text).toContain('[attached: /uploads/123-photo.png]');
  expect((await sent).postDataJSON().text).toContain('[attached: /uploads/456-notes.txt]');
  expect(uploads).toBe(0);
});

test('removing a restored chip persists across reload', async ({ page }) => {
  const made = await open(page, [entry(filesText)]);
  await page.locator('.take-back').click();
  await expect(page.locator('.attachment-chip')).toHaveCount(2);
  await page.getByRole('button', { name: 'Remove photo.png' }).click();
  expect(JSON.parse(await page.evaluate(k => localStorage.getItem(k), 'wc-draft-files:thread:' + made.id)).map(x => x.name)).toEqual(['notes.txt']);
  await page.reload();
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await expect(page.locator('.attachment-chip')).toContainText('notes.txt');
});

test('404 notices distinguish delivery and another take-back and survive polling', async ({ page }) => {
  const q = entry('gone');
  await open(page, [q]);
  let taken = false;
  await page.route('**/take-back', async route => {
    if (taken) await route.fetch();
    await route.fulfill({ status: 404, json: { error: 'gone' } });
  });
  await page.locator('.take-back').click();
  await expect(page.locator('#take-back-note')).toContainText('That message was already sent to the lead.');
  await page.waitForResponse(r => r.url().endsWith('/chat'));
  await expect(page.locator('#take-back-note')).toBeVisible();
  await page.locator('#msg').fill('typing');
  await expect(page.locator('#take-back-note')).toBeHidden();
  taken = true;
  await page.locator('.take-back').click();
  await expect(page.locator('#take-back-note')).toContainText('That message was already taken back.');
  await page.locator('#take-back-dismiss').click();
  await expect(page.locator('#take-back-note')).toBeHidden();
});

test('eligibility includes older ended leads and excludes uncertain and assistant entries', async ({ page }) => {
  const made = await open(page, [entry('uncertain', { submit_id: 'attempt' }), entry('[wc:assistant] internal'), entry('old lead')]);
  await ctx.patch(made.id, t => {
    const s = t.sessions[0];
    const old = { ...s, name: s.name + '-old', live: false, queue: [s.queue.pop()] };
    t.sessions.unshift(old); t.queues[old.name] = old.queue; t.queues[s.name] = s.queue;
  });
  await expect(page.locator('#chat .pending', { hasText: 'uncertain' })).toContainText('may already be sent');
  await expect(page.locator('#chat .pending', { hasText: 'uncertain' }).locator('.take-back')).toHaveCount(0);
  await expect(page.locator('#chat .pending', { hasText: '[wc:assistant]' }).locator('.take-back')).toHaveCount(0);
  const old = page.locator('#chat .pending', { hasText: 'old lead' });
  await expect(old.locator('.take-back')).toBeVisible();
  await expect(old.locator('.send-now')).toHaveCount(0);
  await old.locator('.take-back').click();
  await expect(page.locator('#msg')).toHaveValue('old lead');
});

test('lost take-back response reconciles committed and delivered messages', async ({ page }) => {
  const q = entry('recover me');
  await open(page, [q]);
  await page.route('**/take-back', async route => { await route.fetch(); await route.fulfill({ json: {} }); });
  await page.locator('.take-back').click();
  await expect(page.locator('#msg')).toHaveValue('recover me');
  await expect(page.locator('#take-back-note')).toContainText('Taken back — text is back in the input box.');
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  const delivered = entry('delivered');
  const made = await open(page, [delivered]);
  await page.route('**/take-back', async route => {
    await ctx.patch(made.id, t => { t.sessions[0].queue = []; t.queues[t.sessions[0].name] = []; });
    await route.abort();
  });
  await page.locator('.take-back').click();
  await expect(page.locator('#take-back-note')).toContainText('That message was already sent to the lead.');
});

test('take back preserves restored text during composer submit', async ({ page }) => {
  await open(page, [entry('restore me')]);
  let release, received = false;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/messages', async route => { received = true; await held; await route.fulfill({ json: { ok: true } }); });
  try {
    await page.locator('#msg').fill('sending');
    await page.locator('#send').click();
    await expect.poll(() => received).toBe(true);
    await page.locator('.take-back').click();
    await expect(page.locator('#msg')).toHaveValue('sending\n\nrestore me');
    release();
    await expect(page.locator('#send')).toBeEnabled();
    await expect(page.locator('#msg')).toHaveValue('sending\n\nrestore me');
  } finally { release(); }
});

test('assistant pop-up takes back queued messages and appends its draft', async ({ page }) => {
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) }));
  const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  await ctx.patch(id, t => { t.sessions[0].queue = [entry('popup queued'), entry('uncertain', { submit_id: 'attempt' }), entry('[wc:assistant] internal')]; t.queues = { [t.sessions[0].name]: t.sessions[0].queue }; });
  await page.goto(ctx.server.url + '/app/threads');
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-pending')).toHaveCount(3);
  await expect(page.locator('.wc-asst-queued-tag')).toHaveCount(4);
  await expect(page.locator('.wc-asst-panel')).toContainText('may already be sent');
  await expect(page.locator('.wc-asst-take-back')).toHaveCount(1);
  const input = page.getByRole('textbox', { name: 'Message the assistant' });
  await input.fill('draft');
  await page.locator('.wc-asst-take-back').click();
  await expect(input).toHaveValue('draft\n\npopup queued');
  await expect(page.locator('.wc-asst-take-back')).toHaveCount(0);
});

test('assistant pop-up 404 notices distinguish sent and taken back and can be dismissed', async ({ page }) => {
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) }));
  const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  await ctx.patch(id, t => { t.sessions[0].queue = [entry('gone')]; t.queues = { [t.sessions[0].name]: t.sessions[0].queue }; });
  let taken = false;
  await page.route('**/take-back', async route => {
    if (taken) await route.fetch();
    await route.fulfill({ status: 404, json: { error: 'gone' } });
  });
  await page.goto(ctx.server.url + '/app/threads');
  await page.locator('.wc-asst-float').click();
  await page.locator('.wc-asst-take-back').click();
  const note = page.locator('.wc-asst-take-back-note');
  await expect(note).toContainText('That message was already sent to the lead.');
  await page.getByRole('textbox', { name: 'Message the assistant' }).fill('typing');
  await expect(note).toBeHidden();
  taken = true;
  await page.locator('.wc-asst-take-back').click();
  await expect(note).toContainText('That message was already taken back.');
  await note.getByRole('button', { name: 'Dismiss' }).click();
  await expect(note).toBeHidden();
});

test('assistant pop-up recovers a lost take-back response', async ({ page }) => {
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ assistant: 'on' }) }));
  const id = await page.evaluate(async () => (await (await fetch('/wheelchair/api/assistant')).json()).thread);
  await ctx.patch(id, t => { t.sessions[0].queue = [entry('recover popup')]; t.queues = { [t.sessions[0].name]: t.sessions[0].queue }; });
  await page.route('**/take-back', async route => { await route.fetch(); await route.fulfill({ json: {} }); });
  await page.goto(ctx.server.url + '/app/threads');
  await page.locator('.wc-asst-float').click();
  const input = page.getByRole('textbox', { name: 'Message the assistant' });
  await input.fill('draft');
  await page.locator('.wc-asst-take-back').click();
  await expect(input).toHaveValue('draft\n\nrecover popup');
  await expect(page.locator('.wc-asst-take-back-note')).toContainText('Taken back — text is back in the input box.');
});

test('project-lead pop-up takes back a queued message', async ({ page }) => {
  await page.evaluate(() => fetch('/wheelchair/api/settings/preferences', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project_leads: 'on' }) }));
  const project = await ctx.make({ cli: 'claude' });
  const lead = await ctx.make({ cli: 'claude' });
  await ctx.patch(lead.id, t => { t.project_lead = true; t.sessions[0].queue = [entry('project queued')]; t.queues = { [t.sessions[0].name]: t.sessions[0].queue }; });
  await page.goto(ctx.server.url + '/app/thread?id=' + project.id);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-pending')).toContainText('project queued');
  await page.locator('.wc-asst-take-back').click();
  await expect(page.getByRole('textbox', { name: 'Message the project lead' })).toHaveValue('project queued');
  await expect(page.locator('.wc-asst-pending')).toHaveCount(0);
});

test('queued actions fit desktop and phone viewports', async ({ page }) => {
  await open(page, [entry('A queued message with both actions')]);
  for (const [name, width, height] of [['desktop', 1280, 800], ['phone', 390, 844]]) {
    await page.setViewportSize({ width, height });
    await expect(page.locator('.send-now')).toBeVisible();
    await expect(page.locator('.take-back')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `/home/collin/.gemini/antigravity-cli/brain/90d32d90-ccc1-4aa2-9c31-97708f4de12b/scratch/take-back-${name}.png` });
  }
});
