'use strict';

// Send now and the composer's pending bubbles, across the races between the send reply, the
// chat poll and the lead's transcript.
const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { api, event } = require('./helpers/app');
const { splitFollowTrailer } = require('../../connectors/hub-common.js');

const row = (text, uuid = 'input-1') => JSON.stringify({ type: 'user', uuid, origin: { kind: 'human' }, timestamp: new Date().toISOString(), message: { role: 'user', content: text } }) + '\n';
let ctx;
function expectEnrolledSubmits(lead, messages, intents) {
  const raw = ctx.machine.sessions.get(lead.name).raw_submits;
  const calls = ctx.machine.calls.filter(call => call.method === 'POST'
    && call.path === `/v1/lead-input/${lead.name}/submit`
    && raw.includes(call.body.text));
  const submitted = raw.map(splitFollowTrailer);
  expect(submitted.map(input => input.text)).toEqual(messages);
  expect(calls.map(call => call.body.intent)).toEqual(intents);
  expect(calls.map(call => call.body.text)).toEqual(raw);
  for (const [index, { trailer }] of submitted.entries()) {
    expect(trailer).toContain(`\nref: ${calls[index].body.id}\n`);
    expect(trailer).toMatch(/\nproof: wcft-[a-f0-9]{32}\n/);
  }
  return raw;
}

test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
async function open(page, text, copies = 1, source = 'user', enrolled = true) {
  const made = await ctx.make({ cli: 'claude' });
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  if (enrolled) ctx.enrollForSendNow(made.sessions[0]);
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
  const chat = await page.waitForResponse((r) => isChatPoll(r.url()));
  expect((await chat.json()).page.rows.filter(({ item }) => item?.type === 'human' && item.text === 'same')).toHaveLength(2);
  await expect(humans).toHaveText(['same', 'same']);
});
test('a regular composer send already shown by a poll does not get a queued duplicate', async ({ page }) => {
  const { file, made } = await open(page, '', 0);
  await ctx.patch(made.id, (t) => { t.sessions[0].turn_ended = true; });
  await page.route('**/messages', async (route) => {
    const response = await route.fetch();
    expect(response.status()).toBe(202);
    await expect.poll(() => ctx.machine.sessions.get(made.sessions[0].name).raw_submits?.length).toBe(1);
    const [input] = expectEnrolledSubmits(made.sessions[0], ['regular fast prompt'], ['ordinary']);
    await fs.appendFile(file, row(input));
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
  expectEnrolledSubmits(made.sessions[0], ['old queued message'], ['send_now']);
});

test('a busy lead on an older machine keeps Send now queued without a legacy submit', async ({ page }) => {
  const { made } = await open(page, 'wait for the ordinary turn', 1, 'user', false);
  const response = page.waitForResponse((r) => r.url().endsWith('/send-now'));
  await page.locator('.send-now').click();
  expect(await (await response).json()).toEqual({ sent: false });
  await expect(page.locator('#chat .pending .tag')).toHaveText(['queued']);
  expect(ctx.machine.sessions.get(made.sessions[0].name).submits || []).toEqual([]);
  expect(ctx.machine.sessions.get(made.sessions[0].name).raw_submits || []).toEqual([]);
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
  await expect.poll(() => ctx.machine.sessions.get(made.sessions[0].name).raw_submits?.length).toBe(1);
  expectEnrolledSubmits(made.sessions[0], ['first line\nsecond line'], ['ordinary']);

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

test('two distinct queued IDs with identical text remain visible while overlapping Send now replies await transcript', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  ctx.enrollForSendNow(made.sessions[0]);
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  const text = 'Same text from two queued occurrences';
  const at = [new Date(Date.now() - 1000).toISOString(), new Date().toISOString()];
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], {
      transcript_path: file,
      cli: 'claude',
      ready: true,
      turn_ended: false,
      queue: at.map((time, i) => ({ id: 'queued-' + i, text, source: 'user', at: time })),
    });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });
  const gates = at.map(() => {
    let reached, release;
    const upstream = new Promise((resolve) => { reached = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    return { upstream, reached, gate, release };
  });
  await page.route(`**/api/threads/${made.id}/send-now`, async (route) => {
    const index = at.indexOf(route.request().postDataJSON().at);
    expect(index).toBeGreaterThanOrEqual(0);
    const res = await route.fetch();
    expect(await res.json()).toEqual({ sent: true });
    gates[index].reached();
    await gates[index].gate;
    await route.fulfill({ response: res });
  });

  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.send-now')).toHaveCount(2);
    await page.locator('.send-now').first().click();
    await gates[0].upstream;
    await page.locator('.send-now:enabled').click();
    await gates[1].upstream;

    const afterFirst = page.waitForResponse((res) => res.url().endsWith('/send-now') && res.request().postDataJSON().at === at[0]);
    gates[0].release();
    await afterFirst;
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2);

    const afterSecond = page.waitForResponse((res) => res.url().endsWith('/send-now') && res.request().postDataJSON().at === at[1]);
    gates[1].release();
    await afterSecond;
    const dispatched = expectEnrolledSubmits(made.sessions[0], [text, text], ['send_now', 'send_now']);
    await expect(page.locator('#chat .pending')).toHaveCount(0);

    await fs.appendFile(file, row(dispatched[0], 'input-1'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });

    await fs.appendFile(file, row(dispatched[1], 'input-2'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });
    await expect(page.locator('#chat .pending')).toHaveCount(0);
    const { body: chat } = await api(ctx, `/threads/${made.id}/chat`);
    expect(chat.items.filter(item => item.type === 'human' && item.text === text).map(item => item.id))
      .toEqual(['queued-0', 'queued-1']);
    expect(JSON.stringify(chat)).not.toMatch(/\[wc:follow-through\]|wcft-[a-f0-9]{32}/);
  } finally {
    gates.forEach(({ release }) => release());
  }
});

test('held earlier rejected Send now does not consume later successful transcript entry, and a later retry reconciles cleanly', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  ctx.enrollForSendNow(made.sessions[0]);
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  const text = 'Mixed outcome with retry';
  const at = [new Date(Date.now() - 1000).toISOString(), new Date().toISOString()];
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], {
      transcript_path: file,
      cli: 'claude',
      ready: true,
      turn_ended: false,
      queue: at.map((time, i) => ({ id: 'queued-' + i, text, source: 'user', at: time })),
    });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });
  let releaseFirst, reachedFirst;
  let holdFirst = true;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const firstUpstream = new Promise((resolve) => { reachedFirst = resolve; });
  await page.route(`**/api/threads/${made.id}/send-now`, async (route) => {
    const isFirst = route.request().postDataJSON().at === at[0];
    ctx.machine.leadInputs.get(made.sessions[0].name).refuseBeforeInput = isFirst && holdFirst;
    const response = await route.fetch();
    expect(response.status()).toBe(202);
    expect(await response.json()).toEqual({ sent: !(isFirst && holdFirst) });
    if (isFirst && holdFirst) {
      holdFirst = false;
      reachedFirst();
      await firstGate;
    }
    await route.fulfill({ response });
  });
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.send-now')).toHaveCount(2);
    await page.locator('.send-now').first().click();
    await firstUpstream;
    await page.locator('.send-now:enabled').click();
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(1);

    await fs.appendFile(file, row(text, 'input-1'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(1, { timeout: 5000 });

    const firstReply = page.waitForResponse((r) => r.url().endsWith('/send-now') && r.request().postDataJSON().at === at[0]);
    releaseFirst();
    await firstReply;
    await expect(page.locator('.send-now')).toBeEnabled();
    await expect(page.locator('#chat .pending .tag', { hasText: /^sent$/ })).toHaveCount(0);
    await expect(page.locator('#chat .pending')).toHaveCount(1);

    await page.locator('.send-now').click();
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2);
    await fs.appendFile(file, row(text, 'input-2'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });
    await expect(page.locator('#chat .pending')).toHaveCount(0);
  } finally {
    releaseFirst();
  }
});

test('local pending equal-text entries keep rejected earlier item queued across earlier rejection release and eventual queue delivery', async ({ page }) => {
  const { file, made } = await open(page, '', 0);
  const text = 'Composer equal text mixed';
  const msg = page.locator('#msg');
  await msg.fill(text);
  await page.locator('#send').click();
  await msg.fill(text);
  await page.locator('#send').click();
  await expect(page.locator('.send-now')).toHaveCount(2);

  let rejectFirst = true;
  await page.route(`**/api/threads/${made.id}/send-now`, async (route) => {
    ctx.machine.leadInputs.get(made.sessions[0].name).refuseBeforeInput = rejectFirst;
    rejectFirst = false;
    const response = await route.fetch();
    expect(response.status()).toBe(202);
    await route.fulfill({ response });
  });

  const firstReply = page.waitForResponse((r) => r.url().endsWith('/send-now'));
  await page.locator('.send-now').first().click();
  await firstReply;
  await expect(page.locator('.send-now')).toHaveCount(2);

  const secondReply = page.waitForResponse((r) => r.url().endsWith('/send-now'));
  await page.locator('.send-now').nth(1).click();
  await secondReply;
  await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(1);

  await fs.appendFile(file, row(text, 'input-1'));
  await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(1, { timeout: 5000 });
  await expect(page.locator('#chat .pending .tag', { hasText: /^sent$/ })).toHaveCount(0);
  await expect(page.locator('#chat .pending')).toHaveCount(1);
  await expect(page.locator('.send-now')).toHaveCount(1);

  // The matching completion releases ordinary delivery of the original queued message.
  const completion = await event(ctx, made.id, made.sessions[0].name, 'turn-ended', { receipt_turn_id: 'fixture-active-turn' });
  expect(completion.status).toBe(202);
  await expect(page.locator('.send-now')).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2);
  expectEnrolledSubmits(made.sessions[0], [text, text], ['send_now', 'ordinary']);

  await fs.appendFile(file, row(text, 'input-2'));
  await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });
  await expect(page.locator('#chat .pending')).toHaveCount(0);
});

test('out-of-order replies for two successful equal-text Send now requests keep two sent bubbles and reconcile both', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  ctx.enrollForSendNow(made.sessions[0]);
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  const text = 'Out of order equal text';
  const at = [new Date(Date.now() - 1000).toISOString(), new Date().toISOString()];
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], {
      transcript_path: file,
      cli: 'claude',
      ready: true,
      turn_ended: false,
      queue: at.map((time, i) => ({ id: 'queued-' + i, text, source: 'user', at: time })),
    });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });
  const gates = at.map(() => {
    let reached, release;
    const upstream = new Promise((resolve) => { reached = resolve; });
    const gate = new Promise((resolve) => { release = resolve; });
    return { upstream, reached, gate, release };
  });
  await page.route(`**/api/threads/${made.id}/send-now`, async (route) => {
    const index = at.indexOf(route.request().postDataJSON().at);
    expect(index).toBeGreaterThanOrEqual(0);
    const res = await route.fetch();
    expect(await res.json()).toEqual({ sent: true });
    gates[index].reached();
    await gates[index].gate;
    await route.fulfill({ response: res });
  });
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.send-now')).toHaveCount(2);
    await page.locator('.send-now').first().click();
    await gates[0].upstream;
    await page.locator('.send-now:enabled').click();
    await gates[1].upstream;

    const afterSecond = page.waitForResponse((res) => res.url().endsWith('/send-now') && res.request().postDataJSON().at === at[1]);
    gates[1].release();
    await afterSecond;
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2);

    const afterFirst = page.waitForResponse((res) => res.url().endsWith('/send-now') && res.request().postDataJSON().at === at[0]);
    gates[0].release();
    await afterFirst;
    await expect(page.locator('#chat .pending')).toHaveCount(0);

    await fs.appendFile(file, row(text, 'input-1'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });

    await fs.appendFile(file, row(text, 'input-2'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });
    await expect(page.locator('#chat .pending')).toHaveCount(0);
    const { body: chat } = await api(ctx, `/threads/${made.id}/chat`);
    expect(chat.items.filter(item => item.type === 'human' && item.text === text).map(item => item.id))
      .toEqual(['queued-0', 'queued-1']);
  } finally {
    gates.forEach(({ release }) => release());
  }
});

test('an earlier held reply does not add a bubble when the first transcript row arrives', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  ctx.enrollForSendNow(made.sessions[0]);
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  const text = 'Later claims first while earlier held';
  const at = [new Date(Date.now() - 1000).toISOString(), new Date().toISOString()];
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], {
      transcript_path: file,
      cli: 'claude',
      ready: true,
      turn_ended: false,
      queue: at.map((time, i) => ({ id: 'queued-' + i, text, source: 'user', at: time })),
    });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });
  let releaseFirst, reachedFirst;
  const firstGate = new Promise((resolve) => { releaseFirst = resolve; });
  const firstUpstream = new Promise((resolve) => { reachedFirst = resolve; });
  await page.route(`**/api/threads/${made.id}/send-now`, async (route) => {
    const isFirst = route.request().postDataJSON().at === at[0];
    const res = await route.fetch();
    expect(await res.json()).toEqual({ sent: true });
    if (isFirst) {
      reachedFirst();
      await firstGate;
    }
    await route.fulfill({ response: res });
  });
  try {
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('.send-now')).toHaveCount(2);
    await page.locator('.send-now').first().click();
    await firstUpstream;
    await page.locator('.send-now:enabled').click();
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2);

    await fs.appendFile(file, row(text, 'input-1'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });
    await expect(page.locator('#chat .pending .tag', { hasText: /^sent$/ })).toHaveCount(0);

    const afterFirst = page.waitForResponse((res) => res.url().endsWith('/send-now') && res.request().postDataJSON().at === at[0]);
    releaseFirst();
    await afterFirst;
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2);

    await fs.appendFile(file, row(text, 'input-2'));
    await expect(page.locator('#chat .human:not(.pending)')).toHaveCount(2, { timeout: 5000 });
    await expect(page.locator('#chat .pending')).toHaveCount(0);
  } finally {
    releaseFirst();
  }
});

test('Send now is hidden when delivery_status.follow_update.blocks_send_now is true', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const file = path.join(ctx.state, made.id + '.jsonl');
  await fs.writeFile(file, '');
  ctx.enrollForSendNow(made.sessions[0]);
  await ctx.patch(made.id, (t) => {
    Object.assign(t.sessions[0], {
      transcript_path: file,
      cli: 'claude',
      ready: true,
      turn_ended: false,
      queue: [{ text: 'queued user prompt', source: 'user', at: new Date().toISOString() }],
    });
    t.queues = { [t.sessions[0].name]: t.sessions[0].queue };
  });

  let blocked = true;
  await page.route(`**/api/threads/${made.id}/chat*`, async (route) => {
    const { response, json: data } = await fetchUnconditionalChat(route);
    data.delivery_status = blocked ? {
      follow_update: {
        state: 'active',
        text: 'Delivering a follow update…',
        resume_chat: false,
        blocks_send_now: true,
      },
    } : {};
    await fulfillChatJson(route, response, data);
  });

  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#chat .pending')).toHaveCount(1);
  await expect(page.locator('.send-now')).toHaveCount(0);
  await expect(page.locator('.take-back')).toHaveCount(1);

  blocked = false;
  await expect(page.locator('.send-now')).toHaveCount(1, { timeout: 6000 });
});

test('a lost save response survives reload and a held chat refresh does not block the next thought', async ({ page }) => {
  const { made } = await open(page, '', 0);
  const input = page.locator('#msg');
  const send = page.locator('#send');
  const requests = [];
  await page.route('**/messages', async route => {
    const response = await route.fetch();
    requests.push({ key: route.request().headers()['idempotency-key'], receipt: await response.json() });
    if (requests.length === 1) return route.abort('failed');
    await route.fulfill({ response });
  });
  await input.fill('a thought');
  await send.click();
  await expect.poll(() => requests.length).toBe(1);
  await expect(send).toBeEnabled();
  await page.reload();
  await expect(input).toHaveValue('a thought');
  await expect(send).toBeEnabled();
  let release, entered;
  const gate = new Promise(resolve => { release = resolve; });
  const held = new Promise(resolve => { entered = resolve; });
  await page.route(url => isChatPoll(url, made.id), async route => {
    entered();
    await gate;
    await route.continue();
  });
  try {
    await send.click();
    await held;
    await expect(input).toHaveValue('');
    expect(requests[0].key).toMatch(/^[a-f0-9]{32}$/);
    expect(requests[1]).toEqual(requests[0]);
    await input.fill('a thought');
    await send.click({ timeout: 3000 });
    await expect(input).toHaveValue('');
    expect(requests[2].key).not.toBe(requests[0].key);
    expect(requests[2].receipt.id).not.toBe(requests[0].receipt.id);
    const record = JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', made.id + '.json')));
    expect(record.sessions[0].queue.map(item => item.id)).toEqual([requests[0].receipt.id, requests[2].receipt.id]);
  } finally { release(); }
});

test('native steering sends consecutive messages on the active turn without a queue checkbox', async ({ page }) => {
  const { made } = await open(page, '', 0);
  const queue = page.getByRole('checkbox', { name: 'Queue for the next turn' });
  await ctx.patch(made.id, t => Object.assign(t.sessions[0], {
    transport: 'native', native_runtime: { version: 1, capabilities: ['steer'] }, turn_ended: true,
  }));
  await page.reload();
  await expect(queue).toHaveCount(0);
  const send = async text => {
    const input = page.locator('#msg');
    await input.fill(text);
    const saved = page.waitForResponse(r => r.url().endsWith('/messages'));
    await page.locator('#send').click();
    expect((await saved).status()).toBe(202);
    await expect(input).toHaveValue('');
  };
  const machine = ctx.machine.sessions.get(made.sessions[0].name);
  await send('first');
  await expect.poll(() => machine.raw_submits?.length).toBe(1);
  await send('correction');
  await expect.poll(() => machine.raw_submits?.length).toBe(2);
  expectEnrolledSubmits(made.sessions[0], ['first', 'correction'], ['ordinary', 'send_now']);
  await expect(page.locator('.human.pending')).toHaveCount(0);
});

for (const phone of [false, true]) {
  test('native Stop sits in the header menu on ' + (phone ? 'a phone' : 'desktop') + ', binds the displayed turn and disables repeat clicks', async ({ page }) => {
    const { made } = await open(page, '', 0);
    if (phone) await page.setViewportSize({ width: 375, height: 780 });
    const stop = page.locator('#head-menu #stop-turn');
    await expect(page.locator('#head-menu-toggle')).toBeVisible();
    await expect(stop).toHaveCount(0);
    await ctx.patch(made.id, thread => {
      const lead = thread.sessions[0];
      Object.assign(lead, {
        transport: 'native', native_runtime: { version: 1, capabilities: ['steer', 'interrupt'] },
        active_completion_hold: { turn_id: 'active', session_instance: lead.session_instance, pane_generation: lead.pane_generation },
      });
    });
    await page.reload();
    await expect(stop).toBeHidden();
    await expect(page.locator('#composer').getByRole('button', { name: /stop/i })).toHaveCount(0);
    const input = page.locator('#msg');
    await input.fill('another thought');
    await page.locator('#head-menu-toggle').click();
    await expect(stop).toHaveText('Stop the lead');
    // A refusal stays readable in the menu across later polls, and Stop can be tried again.
    await page.route('**/stop-turn', route => route.fulfill({ status: 409, json: { error: 'This turn is no longer available to stop' } }), { times: 1 });
    await stop.click();
    const refusal = page.locator('#head-menu [role=alert]');
    await expect(refusal).toHaveText('Not stopped: This turn is no longer available to stop');
    await page.waitForResponse(r => r.url().includes('/chat'));
    await page.waitForResponse(r => r.url().includes('/chat'));
    await expect(refusal).toBeVisible();
    await expect(stop).toBeEnabled();
    const response = page.waitForResponse(r => r.url().endsWith('/stop-turn'));
    await stop.click();
    const result = await response;
    expect(result.request().postDataJSON().turn_key).toMatch(/^[a-f0-9]{64}$/);
    expect(result.status()).toBe(202);
    await expect(input).toHaveValue('another thought');
    await expect(stop).toHaveText('Stopping…');
    await expect(stop).toBeDisabled();
    await expect(refusal).toHaveCount(0);
    // The turn ending takes Stop away without closing the menu.
    await ctx.patch(made.id, thread => { thread.sessions[0].turn_ended = true; delete thread.sessions[0].active_completion_hold; });
    await expect(stop).toHaveCount(0);
    await expect(page.locator('#head-menu')).toBeVisible();
  });
}

test('native command review shows literal text and sends only a one-request decision', async ({ page }) => {
  const { made } = await open(page, '', 0);
  await ctx.patch(made.id, thread => Object.assign(thread.sessions[0], {
    transport: 'native', native_runtime: { version: 1, capabilities: ['answer'], versionString: 'test' },
  }));
  let answered;
  await page.route('**/native-review', route => {
    if (route.request().method() === 'POST') {
      answered = route.request().postDataJSON();
      return route.fulfill({ status: 202, json: { outcome: 'uncertain' } });
    }
    return route.fulfill({ json: { work: answered ? 'active' : 'blocked', latest: 12,
      review: answered ? null : { key: 'one-time', command: 'echo "<b>hello</b>"', cwd: '/scratch' } } });
  });
  await page.reload();
  await expect(page.locator('#native-command')).toContainText('echo "<b>hello</b>"');
  await expect(page.locator('#native-command b')).toHaveCount(0);
  await page.getByRole('button', { name: 'Allow once' }).click();
  await expect.poll(() => answered).toEqual({ key: 'one-time', decision: 'allow' });
  await expect(page.locator('#native-review')).toBeHidden();
  await expect(page.locator('#native-status')).toBeHidden();
});

for (const authentication of [false, true]) test('a native ' + (authentication ? 'authentication' : 'usage') + ' hold keeps Send now unavailable until explicit resume', async ({ page }) => {
  const { made } = await open(page, 'retained');
  await ctx.patch(made.id, thread => Object.assign(thread.sessions[0], {
    transport: 'native', native_runtime: { version: 1, capabilities: ['steer'] },
    turn_ended: true, native_limit: { key: 'held', authentication },
  }));
  await page.reload();
  await expect(page.locator('#native-limit')).toContainText(authentication ? 'rejected this sign-in' : 'usage limit');
  await expect(page.locator('.send-now')).toHaveCount(0);
  const resumed = page.waitForResponse(r => r.url().endsWith('/resume-native-queue'));
  await page.getByRole('button', { name: 'Resume queue' }).click();
  expect((await resumed).status()).toBe(202);
  await expect(page.locator('#native-limit')).toBeHidden();
  const machine = ctx.machine.sessions.get(made.sessions[0].name);
  await expect.poll(() => machine.raw_submits?.length).toBe(1);
  expectEnrolledSubmits(made.sessions[0], ['retained'], ['ordinary']);
});

test('a helper tool decision shows the helper and binds the click to that session', async ({ page }) => {
  const { made } = await open(page, '', 0);
  const helper = 'wc-' + made.id + '-researcher-1';
  await ctx.patch(made.id, thread => {
    Object.assign(thread.sessions[0], { transport: 'native', native_runtime: { version: 1, capabilities: ['steer'] } });
    thread.sessions.push({ name: helper, role: 'researcher', cli: 'kimi', live: true, turn_ended: false, status: 'ready', ready: true,
      transport: 'native', native_runtime: { version: 1, capabilities: ['answer'], versionString: '2.10.1' }, queue: [] });
  });
  let answered;
  await page.route('**/native-review', route => {
    if (route.request().method() === 'POST') {
      answered = route.request().postDataJSON();
      return route.fulfill({ status: 202, json: { outcome: 'uncertain' } });
    }
    return route.fulfill({ json: { work: answered ? 'idle' : 'blocked', latest: 8,
      review: answered ? null : { helper, kind: 'tool', key: 'helper-key', command: 'Wheelchair tool wheelchair_read_context()', cwd: '/scratch' } } });
  });
  await page.reload();
  await expect(page.locator('#composer #native-status')).toHaveCount(0);
  await expect(page.locator('#native-review-title')).toHaveText('Allow the agent to read a page of its handoff?');
  await expect(page.locator('#native-command')).toBeHidden();
  await page.locator('#native-details summary').click();
  await expect(page.locator('#native-command')).toContainText(helper);
  await expect(page.locator('#native-command')).toContainText('wheelchair_read_context()');
  await page.locator('#native-deny').click();
  await expect.poll(() => answered).toEqual({ key: 'helper-key', decision: 'deny', helper });
  await expect(page.locator('#native-review')).toBeHidden();
});

test('a session list request stays in chat and leaves the draft alone', async ({ page }) => {
  const { made } = await open(page, '', 0);
  await ctx.patch(made.id, thread => Object.assign(thread.sessions[0], {
    transport: 'native', native_runtime: { version: 1, capabilities: ['answer'], versionString: '1.5.32' },
  }));
  let requested = false;
  await page.route('**/native-review', route => route.fulfill({ json: {
    work: requested ? 'blocked' : 'active', latest: 92,
    review: requested ? { key: 'list', kind: 'tool', command: 'Wheelchair tool wheelchair_session_list()', cwd: '/scratch' } : null,
  } }));
  await page.reload();
  await page.locator('#msg').fill('Keep this draft');
  requested = true;
  await expect(page.locator('.chat-wrap #native-review-title')).toHaveText('Allow the agent to list sessions in this thread?');
  await expect(page.locator('#native-command')).toBeHidden();
  await expect(page.locator('#composer')).not.toContainText('Allow once');
  await expect(page.locator('#msg')).toHaveValue('Keep this draft');
  await expect(page.locator('#native-status')).not.toContainText('Event 92');
});

test('a native dispatch shows one sending label without offering to resend', async ({ page }) => {
  const { made } = await open(page, 'hello');
  await ctx.patch(made.id, t => {
    const lead = t.sessions[0];
    Object.assign(lead, { transport: 'native', session_instance: 'instance' });
    Object.assign(lead.queue[0], { id: 'queue-id', submit_id: 'dispatch', _lead_input: {
      id: 'dispatch', entry_id: 'queue-id', session: lead.name, session_instance: 'instance', state: 'possible_dispatch', text: 'hello',
    } });
    t.queues[lead.name] = lead.queue;
  });
  await page.reload();
  await expect(page.locator('#chat .pending .tag')).toHaveText(['sending']);
  await expect(page.locator('#queued-note')).toBeHidden();
  await expect(page.locator('#chat .pending button')).toHaveCount(0);
});
