'use strict';

// Send now and the composer's pending bubbles, across the races between the send reply, the
// chat poll and the lead's transcript.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const row = (text, uuid = 'input-1') => JSON.stringify({ type: 'user', uuid, origin: { kind: 'human' }, timestamp: new Date().toISOString(), message: { role: 'user', content: text } }) + '\n';
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
async function open(page, text, copies = 1, source = 'user', enrolled = true) {
  const made = await ctx.make({ cli: 'claude' });
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  if (enrolled) {
    ctx.machine.leadInputs.set(made.sessions[0].name, {
      status: {
        protocol: 1, enrolled: true, enrollment_id: 'fixture-enrollment',
        session_instance: 'fixture-session', pane_generation: 1, account: 'default-claude', turn_id: 'fixture-active-turn',
      },
      receipts: new Map(),
    });
  }
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], { transcript_path: file, cli: 'claude', ready: true, turn_ended: false, queue: Array.from({ length: copies }, (_, i) => ({ text, source, at: new Date(Date.now() + i).toISOString() })) });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
  await expect(page.locator('.send-now')).toHaveCount(copies);
  return { file, made };
}
test('a rejected machine submission leaves exactly one queued bubble', async ({ page }) => {
  await open(page, 'retry me');
  ctx.machine.submitOk = false;
  const response = page.waitForResponse((r) => r.url().endsWith('/send-now'));
  await page.locator('.send-now').click();
  expect(await (await response).json()).toEqual({ sent: false });
  await expect(page.locator('.send-now')).toHaveText('Send now');
  await expect(page.locator('#chat .pending')).toHaveCount(1);
  await expect(page.locator('#chat .pending .tag')).toHaveText(['queued', 'may already be sent'], { timeout: 1500 });
});
test('a chat poll ahead of the send response does not leave a duplicate', async ({ page }) => {
  const { file } = await open(page, 'arrived quickly');
  await page.route('**/send-now', async (route) => {
    const response = await route.fetch();
    expect(await response.json()).toEqual({ sent: true });
    await fs.appendFile(file, row('arrived quickly'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveText('arrived quickly');
    await route.fulfill({ response });
  });
  await page.locator('.send-now').click();
  await page.waitForResponse((r) => r.url().endsWith('/send-now'));
  await expect(page.locator('#chat .human')).toHaveCount(1, { timeout: 4500 });
});
test('a later identical send remains visible while only the earlier send is in the transcript', async ({ page }) => {
  const { file } = await open(page, 'same', 2);
  const humans = page.locator('#chat .human:not(.pending)');
  await page.locator('.send-now').first().click();
  await expect(humans).toHaveText(['same']);
  await expect(page.locator('#chat .pending .tag')).toHaveText(['queued']);
  await page.locator('.send-now').click();
  await expect(humans).toHaveText(['same', 'same']);
  await expect(page.locator('#chat .pending')).toHaveCount(0);
  await fs.appendFile(file, row('same'));
  const chat = await page.waitForResponse((r) => r.url().endsWith('/chat'));
  expect((await chat.json()).items.filter((item) => item.type === 'human' && item.text === 'same')).toHaveLength(2);
  await expect(humans).toHaveText(['same', 'same']);
});
test('a regular composer send already shown by a poll does not get a queued duplicate', async ({ page }) => {
  const { file, made } = await open(page, '', 0);
  await ctx.patch(made.id, (t) => { t.sessions[0].turn_ended = true; });
  await page.route('**/messages', async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(202);
    expect(ctx.machine.sessions.get(made.sessions[0].name).submits).toEqual(['regular fast prompt']);
    await fs.appendFile(file, row('regular fast prompt'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveText('regular fast prompt');
    await route.fulfill({ response });
  });
  await page.locator('#msg').fill('regular fast prompt');
  await page.locator('#send').click();
  await expect(page.locator('#msg')).toHaveValue('');
  await expect(page.locator('#chat .human')).toHaveCount(1, { timeout: 4500 });
  await expect(page.locator('#queued-note')).toBeHidden();
});

test('an old queued message remains pending and can be sent now', async ({ page }) => {
  const { made } = await open(page, 'old queued message', 1, 'collin');
  await expect(page.locator('#chat .pending .tag')).toHaveText(['queued']);
  await page.locator('.send-now').click();
  await expect(page.locator('#chat .human:not(.pending)')).toHaveText(['old queued message']);
  await expect(page.locator('#chat .pending')).toHaveCount(0);
  expect(ctx.machine.sessions.get(made.sessions[0].name).submits).toContain('old queued message');
});

test('a busy lead on an older machine keeps Send now queued without a legacy submit', async ({ page }) => {
  const { made } = await open(page, 'wait for the ordinary turn', 1, 'user', false);
  const response = page.waitForResponse((r) => r.url().endsWith('/send-now'));
  await page.locator('.send-now').click();
  expect(await (await response).json()).toEqual({ sent: false });
  await expect(page.locator('#chat .pending .tag')).toHaveText(['queued']);
  expect(ctx.machine.sessions.get(made.sessions[0].name).submits || []).toEqual([]);
});

test('Enter sends, Shift+Enter starts a new line, and the switch turns Enter-to-send off', async ({ page }) => {
  const { made } = await open(page, '', 0);
  await ctx.patch(made.id, (t) => { t.sessions[0].turn_ended = true; });
  const msg = page.locator('#msg');
  await msg.fill('first line');
  await msg.press('Shift+Enter');
  await msg.pressSequentially('second line');
  await expect(msg).toHaveValue('first line\nsecond line');
  const sent = page.waitForResponse((r) => r.url().endsWith('/messages'));
  await msg.press('Enter');
  expect((await sent).status()).toBe(202);
  await expect(msg).toHaveValue('');
  expect(ctx.machine.sessions.get(made.sessions[0].name).submits).toEqual(['first line\nsecond line']);

  await page.goto(ctx.server.url + '/app/settings#you');
  const group = page.getByRole('radiogroup', { name: 'Enter to send' });
  await expect(group.getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  await group.getByRole('radio', { name: 'Off' }).click();
  await expect(group.getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await page.goto(ctx.server.url + '/app/thread?id=' + made.id);
  await msg.fill('no send');
  await msg.press('Enter');
  await expect(msg).toHaveValue('no send\n');
});
