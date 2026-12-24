'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const {
  fetchUnconditionalChat,
  fulfillChatJson,
  isChatPoll,
  startWorld,
  signIn,
} = require('./helpers/app-threads-world');

let ctx;
let clockBase;

test.beforeAll(async () => {
  ctx = await startWorld({ allowReset: true });
});

test.afterAll(async () => {
  await ctx?.close();
});

test.beforeEach(async ({ page }) => {
  await ctx.reset();
  clockBase = Date.now() - 120_000;
  await installVoiceFakes(page);
  await signIn(page, ctx);
});

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: 'ignoreErrors' });
});

test('the thread mic is an unlabelled icon that lines up with the buttons beside it', { tag: '@firefox' }, async ({ page }) => {
  await openThread(page, [timed('human', 'Ready', 0)]);
  for (const [width, height, size] of [[390, 844, 44], [1280, 800, 36]]) {
    await page.setViewportSize({ width, height });
    const [mic, icon, attach, send] = await Promise.all(['.voice-mic', '.voice-mic-icon svg', '#attach', '#send']
      .map((selector) => page.locator('#composer ' + selector).boundingBox()));
    expect([mic.width, mic.height, attach.width, send.width]).toEqual([size, size, size, size]);
    expect([mic.y, attach.y]).toEqual([send.y, send.y]);
    expect(attach.x - mic.x - mic.width).toBeCloseTo(send.x - attach.x - attach.width, 1);
    expect(icon.x + icon.width / 2).toBeCloseTo(mic.x + mic.width / 2, 1);
    expect(icon.y + icon.height / 2).toBeCloseTo(mic.y + mic.height / 2, 1);
  }
  await expect(page.locator('#composer .voice-mic')).toHaveText('');
  await expect(page.locator('#composer .voice-above')).toHaveJSProperty('offsetHeight', 0);
});

test('Enter and Space activate the mic button from the keyboard', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const mic = page.getByRole('button', { name: 'Start voice input' });
  await mic.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.voice-listening')).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.locator('.voice-listening')).toBeHidden();
  await page.keyboard.press('Space');
  await expect(page.locator('.voice-listening')).toBeVisible();
  expect(await recognitionCount(page)).toBe(2);
  await page.keyboard.press('Escape');
});

test('a mic tap keeps listening and a hold stops on release', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const mic = page.locator('.voice-mic');
  await mic.click();
  await expect(page.locator('.voice-listening')).toBeVisible();
  await mic.click();
  await expect(page.locator('.voice-listening')).toBeHidden();
  await page.mouse.move(0, 0);
  await mic.hover();
  await page.mouse.down();
  await expect(page.locator('.voice-listening')).toBeVisible();
  await page.waitForTimeout(420);
  await page.mouse.up();
  await expect(page.locator('.voice-listening')).toBeHidden();
  expect(await recognitionCount(page)).toBe(2);
});

test('push to talk shows live words and keeps them with review on', async ({ page }) => {
  const made = await openThread(page, [timed('human', 'Existing draft', 0)]);
  const message = page.locator('#msg');
  await message.fill('Existing draft');
  await pressShortcut(page);
  await emitPartial(page, 'spoken words');
  await expect(message).toHaveValue('Existing draft spoken words');
  await emitFinal(page, 'spoken words');
  await page.waitForTimeout(240);
  await releaseShortcut(page);
  await expect(message).toHaveValue('Existing draft spoken words');
  expect(await countRequests(page, '/messages')).toBe(0);
  expect(made.id).toBeTruthy();
});

test('an arrow-key push-to-talk shortcut starts and stops listening', async ({ page }) => {
  await setStorage(page, 'voice-shortcut', 'Ctrl+ArrowUp');
  await openThread(page, [timed('human', 'Ready', 0)]);
  const message = page.locator('#msg');
  await message.focus();
  await page.keyboard.down('Control');
  await page.keyboard.down('ArrowUp');
  await expect(page.locator('.voice-listening')).toBeVisible();
  expect(await recognitionCount(page)).toBe(1);
  await emitPartial(page, 'arrow words');
  await expect(message).toHaveValue('arrow words');
  await page.keyboard.up('ArrowUp');
  await page.keyboard.up('Control');
  await expect(page.locator('.voice-listening')).toBeHidden();
});

test('review off sends dictated words through the normal messages route', async ({ page }) => {
  const made = await openThread(page, [timed('human', 'Ready', 0)]);
  await setStorage(page, 'voice-review', '0');
  const requests = [];
  await page.route('**/messages', collectMessageRequest);
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitFinal(page, 'send these words');
  const request = page.waitForRequest(requestIsMessage);
  await page.getByRole('button', { name: 'Finish voice input' }).click();
  requests.push(await request);
  expect(requests).toHaveLength(1);
  expect(requests[0].postData()).toContain('send these words');
  expect(requests[0].url()).toMatch(/\/messages(?:\?|$)/);
  expect(made.id).toBeTruthy();

  async function collectMessageRequest(route) {
    const response = await route.fetch();
    await route.fulfill({ response });
  }
});

test('a shortcut released before two hundred milliseconds changes nothing', async ({ page }) => {
  await openThread(page, [timed('human', 'Keep this draft', 0)]);
  const message = page.locator('#msg');
  await message.fill('Keep this draft');
  await pressShortcut(page);
  await releaseShortcut(page);
  await expect(message).toHaveValue('Keep this draft');
  expect(await recognitionCount(page)).toBe(1);
  expect(await recognitionAborts(page)).toBe(1);
  expect(await page.locator('.voice-note').textContent()).toBe('');
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('Escape discards only the text from the active listening session', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const message = page.locator('#msg');
  await message.fill('Keep this');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitFinal(page, 'discard this');
  await expect(message).toHaveValue('Keep this discard this');
  await page.keyboard.press('Escape');
  await expect(message).toHaveValue('Keep this');
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('dictation preserves an existing draft and chosen attachment', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.locator('#msg').fill('Draft before voice');
  await page.locator('#attachment-input').setInputFiles({
    name: 'voice-note.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('attachment stays selected'),
  });
  await expect(page.locator('.attachment-chip')).toContainText('voice-note.txt');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitFinal(page, 'added words');
  await page.getByRole('button', { name: 'Finish voice input' }).click();
  await expect(page.locator('#msg')).toHaveValue('Draft before voice added words');
  await expect(page.locator('.attachment-chip')).toContainText('voice-note.txt');
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('a hidden page stops listening and keeps text without sending when review is off', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await setStorage(page, 'voice-review', '0');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'keep this phrase');
  await emitFinal(page, 'keep this phrase');
  await hideDocument(page);
  await expect(page.locator('#msg')).toHaveValue('keep this phrase');
  await expect(page.locator('.voice-listening')).toBeHidden();
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('a refused microphone shows all three availability note lines', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitError(page, 'not-allowed');
  await expect(page.locator('.voice-note')).toContainText("Voice input isn't available.");
  await expect(page.locator('.voice-note')).toContainText('Your browser blocked microphone access.');
  await expect(page.locator('.voice-note')).toContainText('You can keep typing below.');
  await expect(page.locator('.voice-note br')).toHaveCount(2);
});

test('an unsupported browser shows the unsupported voice input note', async ({ page }) => {
  await installVoiceFakes(page, { recognition: false });
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await expect(page.locator('.voice-note')).toContainText("Voice input isn't available.");
  await expect(page.locator('.voice-note')).toContainText(
    "This browser doesn't support voice input.",
  );
  await expect(page.locator('.voice-note')).toContainText('You can keep typing below.');
  expect(await recognitionCount(page)).toBe(0);
});

test('stopping before any words arrive restores the draft and shows the catch note', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const message = page.locator('#msg');
  await message.fill('Draft stays');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await page.getByRole('button', { name: 'Finish voice input' }).click();
  await expect(message).toHaveValue('Draft stays');
  await expect(page.locator('.voice-note')).toHaveText("I didn't catch that");
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('words on screen survive a finish the browser never corrects', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.locator('#msg').fill('Draft');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'words you can see');
  await page.getByRole('button', { name: 'Finish voice input' }).click();
  await expect(page.locator('.voice-listening')).toBeHidden();
  await expect(page.locator('#msg')).toHaveValue('Draft words you can see');
  await expect(page.locator('.voice-note')).toBeHidden();
});

test('words on screen survive an empty update before the browser stops', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await setStorage(page, 'voice-review', '0');
  await page.locator('#msg').fill('Draft');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'keep these words');
  await emitResults(page, [['', false]]);
  await expect(page.locator('#msg')).toHaveValue('Draft keep these words');
  const sent = page.waitForRequest((request) => request.method() === 'POST' &&
    request.url().endsWith('/messages'));
  await page.getByRole('button', { name: 'Finish voice input' }).click();
  expect((await sent).postData()).toContain('Draft keep these words');
});

test('a correction that lands after finishing replaces the words on screen', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.evaluate(() => { window.SpeechRecognition.prototype.stop = () => {}; });
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'wreck a nice beach');
  await page.getByRole('button', { name: 'Finish voice input' }).click();
  await emitFinal(page, 'recognize speech');
  await expect(page.locator('#msg')).toHaveValue('recognize speech');
});

test('every phrase the browser is still working on stays visible', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitResults(page, [['first part', false], [' second part', false]]);
  await expect(page.locator('#msg')).toHaveValue('first part second part');
});

for (const [name, steps, wanted] of [
  ['editing one phrase leaves the next one to be corrected once', [
    [['first', false], ['second', false]], ['first', 'mine'],
    [['first', true], ['second revised', false]],
  ], 'Draft mine second revised'],
  ['an edited phrase keeps the edit and still gains new words', [
    [['hello wrold', false]], ['wrold', 'world'], [['hello wrold and more', true]],
  ], 'Draft hello world and more'],
  ['a phrase the browser drops as it finishes stays on screen', [
    [['first passed', false], ['second phrase', false]], [['first pass', true]],
  ], 'Draft first pass second phrase'],
  ['words after a dropped phrase are added, not written over it', [
    [['first', false], ['second', false]], [['first', true]],
    [['first', true], ['third', false]],
  ], 'Draft first second third'],
  ['phrases folded into one are not shown twice', [
    [['I would', false], ['start by', false]], [['I would start by checking', true]],
  ], 'Draft I would start by checking'],
  ['a number folded into digits is not shown twice', [
    [['it costs twenty', false], ['five', false]], [['it costs 25', true]],
  ], 'Draft it costs 25'],
  ['phrases folded into an edited one are not shown twice', [
    [['I would', false], ['start by', false]], ['would', 'could'],
    [['I would start by checking', true]],
  ], 'Draft I could start by checking'],
]) {
  test(name, async ({ page }) => {
    await openThread(page, [timed('human', 'Start', 0)]);
    const message = page.locator('#msg');
    await message.fill('Draft');
    await page.getByRole('button', { name: 'Start voice input' }).click();
    for (const step of steps) {
      if (typeof step[0] === 'string') {
        await replaceWord(page, step[0], step[1]);
      } else await emitResults(page, step);
    }
    await expect(message).toHaveValue(wanted);
  });
}

for (const [name, spoken, edit, wanted] of [
  ['a word swapped for a spoken one that ends alike', 'send',
    (page) => replaceWord(page, 'send', 'amend'), 'Draft amend'],
  ['a word swapped for a spoken one that starts alike', 'send',
    (page) => replaceWord(page, 'send', 'sent'), 'Draft sent'],
  ['punctuation typed after it, against the word before', 'hello', async (page) => {
    await page.keyboard.press('End');
    await page.keyboard.type('!');
  }, 'Draft!'],
  ['a typed letter equal to the spoken one beside it', 'apple', async (page) => {
    await page.locator('#msg').evaluate((box) => box.setSelectionRange(6, 6));
    await page.keyboard.type('a');
    await page.keyboard.press('Delete');
  }, 'Draft a'],
]) {
  test('Discard keeps ' + name, async ({ page }) => {
    await openThread(page, [timed('human', 'Start', 0)]);
    const message = page.locator('#msg');
    await message.fill('Draft');
    await page.getByRole('button', { name: 'Start voice input' }).click();
    await emitFinal(page, spoken);
    await message.focus();
    await edit(page);
    await page.getByRole('button', { name: 'Discard spoken words' }).click();
    await expect(message).toHaveValue(wanted);
  });
}

test('punctuation typed against a spoken phrase stays attached to it', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const message = page.locator('#msg');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'helo');
  await message.press('Home');
  await message.pressSequentially('"');
  await message.press('End');
  await message.pressSequentially('!"');
  await emitFinal(page, 'hello');
  await expect(message).toHaveValue('"hello!"');
  await emitFinal(page, 'again');
  await expect(message).toHaveValue('"hello!" again');
});

test('Discard finds the spoken words after typing on both sides of them', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await setStorage(page, 'voice-review', '0');
  const message = page.locator('#msg');
  await message.fill('Draft');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'spoken');
  await message.press('Home');
  await message.pressSequentially('My ');
  await message.press('End');
  await message.pressSequentially(' later');
  await page.getByRole('button', { name: 'Discard spoken words' }).click();
  await expect(message).toHaveValue('My Draft later');
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('Discard removes spoken words, keeps typed ones and never sends', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await setStorage(page, 'voice-review', '0');
  const message = page.locator('#msg');
  await message.fill('Draft');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitFinal(page, 'spoken words');
  await message.press('End');
  await message.pressSequentially(' typed');
  await emitPartial(page, 'more speech');
  await expect(message).toHaveValue('Draft spoken words typed more speech');
  await page.getByRole('button', { name: 'Discard spoken words' }).click();
  await expect(message).toHaveValue('Draft typed');
  await expect(page.locator('.voice-listening')).toBeHidden();
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('typing while the mic is on is never overwritten by later speech', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const message = page.locator('#msg');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'live phrase');
  await message.press('Home');
  await message.pressSequentially('Typed first ');
  await emitFinal(page, 'final phrase');
  await expect(message).toHaveValue('Typed first final phrase');
  await emitPartial(page, 'misherd');
  await message.press('End');
  await message.press('Backspace');
  await emitFinal(page, 'misheard');
  await expect(message).toHaveValue('Typed first final phrase misher');
  await emitFinal(page, 'next phrase');
  await expect(message).toHaveValue('Typed first final phrase misher next phrase');
});

test('other recognition errors keep dictated text and show a short reason', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await setStorage(page, 'voice-review', '0');
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'words to keep');
  await emitError(page, 'network');
  await expect(page.locator('#msg')).toHaveValue('words to keep');
  await expect(page.locator('.voice-note')).toHaveText('Voice input stopped: network');
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('spoken replies skip items seen while off and shorten only later replies', async ({ page }) => {
  clockBase = Date.now() + 60_000;
  const lines = [timed('human', 'Start', 0), timed('assistant', 'Old reply.', 1000)];
  const made = await openThread(page, lines);
  await ctx.timedTranscript(made.id, [...lines, timed('assistant', 'Arrived while off.', 2000)]);
  await expect(page.locator('#chat')).toContainText('Arrived while off.', { timeout: 15000 });
  await turnOnSpokenReplies(page);
  await expect(page.locator('#head-menu .voice-toggle')).toHaveAttribute('aria-checked', 'true');
  await expect.poll(() => spokenTexts(page)).toEqual([]);
  await ctx.timedTranscript(made.id, [
    ...lines,
    timed('assistant', 'Arrived while off.', 2000),
    timed('assistant', 'New reply.\n```js\nsecret();\n```', 3000),
  ]);
  await expect(page.locator('#chat')).toContainText('New reply.', { timeout: 15000 });
  await expect.poll(() => spokenTexts(page)).toContain('New reply. More on screen.');
  expect((await spokenTexts(page)).join(' ')).not.toContain('secret');
  expect(await page.evaluate(() => window.__voiceFake.speeches
    .filter((entry) => entry.text)
    .every((entry) => entry.utterance.lang === 'en-US'))).toBe(true);
});

test('Stop speaking cancels the current reply and clears queued replies', async ({ page }) => {
  clockBase = Date.now() + 60_000;
  const lines = [timed('human', 'Start', 0)];
  const made = await openThread(page, lines);
  await turnOnSpokenReplies(page);
  await ctx.timedTranscript(made.id, [
    ...lines,
    timed('assistant', 'First new reply.', 2000),
    timed('assistant', 'Second queued reply.', 3000),
  ]);
  await expect(page.locator('#chat')).toContainText('Second queued reply.', { timeout: 15000 });
  await expect(page.locator('.voice-speech-row')).toContainText('Reading short reply');
  await page.locator('.voice-speech-row').getByRole('button', { name: 'Stop speaking' }).click();
  await expect(page.locator('.voice-speech-row')).toHaveCount(0);
  expect(await speechCancelCount(page)).toBeGreaterThan(0);
  await page.waitForTimeout(50);
  expect(await spokenTexts(page)).toEqual(['First new reply.']);
});

test('a new open question is read with lettered choices and on-screen directions', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const made = await openThread(page, [timed('human', 'Start', 0)]);
  const cards = await injectCards(page, made.id);
  await turnOnSpokenReplies(page);
  cards.push(questionCard('question-voice', Date.now() + 1000));
  await expect(page.locator('#card-question-voice')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => spokenTexts(page)).toContain(
    'Where should the reply go? Choices: A, In the browser B, In the hub Tap a choice on screen.',
  );
  await expect(page.locator('#card-question-voice')).toContainText('In the browser');
  await expect(page.locator('#card-question-voice')).toContainText('In the hub');
  const stop = page.getByRole('button', { name: 'Stop speaking' });
  await stop.scrollIntoViewIfNeeded();
  const position = await stop.evaluate((button) => {
    const bounds = button.getBoundingClientRect();
    const card = button.closest('.card').getBoundingClientRect();
    const target = document.elementFromPoint(bounds.left + bounds.width / 2, bounds.top + bounds.height / 2);
    return { below: bounds.top >= card.bottom, clickable: target === button || button.contains(target) };
  });
  expect(position).toEqual({ below: true, clickable: true });
});

test('a new approval card is announced without pressing it', async ({ page }) => {
  const made = await openThread(page, [timed('human', 'Start', 0)]);
  const cards = await injectCards(page, made.id);
  const presses = [];
  await page.route(`**/api/threads/${made.id}/cards/*/press`, collectPress);
  await turnOnSpokenReplies(page);
  cards.push({
    id: 'approval-voice',
    kind: 'approval',
    title: 'A plan needs review',
    at: new Date(Date.now() + 1000).toISOString(),
    created_at: new Date(Date.now() + 1000).toISOString(),
    objections: [],
    ready: { ok: false, missing: ['one check'] },
    answered: false,
    system: false,
  });
  await expect(page.locator('#card-approval-voice')).toBeVisible({ timeout: 15000 });
  await expect.poll(() => spokenTexts(page)).toContain(
    'A card needs you on screen: A plan needs review',
  );
  expect(presses).toEqual([]);

  async function collectPress(route) {
    presses.push(route.request().url());
    await route.fulfill({ status: 202, contentType: 'application/json', body: '{}' });
  }
});

test('mic and shortcut leave question answers untouched and fill only the thread composer', async ({ page }) => {
  const made = await openThread(page, [timed('human', 'Start', 0)]);
  const cards = await injectCards(page, made.id);
  const presses = [];
  await page.route(`**/api/threads/${made.id}/cards/*/press`, collectPress);
  cards.push(questionCard('question-target', Date.now() + 1000));
  const ownWords = page.locator('#card-question-target .own-words textarea');
  await expect(ownWords).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitFinal(page, 'mic composer text');
  await page.getByRole('button', { name: 'Finish voice input' }).click();
  await expect(page.locator('.voice-listening')).toBeHidden();
  await expect(page.locator('#msg')).toHaveValue('mic composer text');
  await expect(ownWords).toHaveValue('');

  await page.locator('#msg').fill('');
  await ownWords.focus();
  await pressShortcut(page);
  await emitFinal(page, 'shortcut composer text');
  await page.waitForTimeout(240);
  await releaseShortcut(page);
  await expect(page.locator('#msg')).toHaveValue('shortcut composer text');
  await expect(ownWords).toHaveValue('');
  expect(presses).toEqual([]);

  async function collectPress(route) {
    presses.push(route.request().url());
    await route.fulfill({ status: 202, contentType: 'application/json', body: '{}' });
  }
});

test('a refused first speech offers tap to unlock and retries the queued item', async ({ page }) => {
  clockBase = Date.now() + 60_000;
  const lines = [timed('human', 'Start', 0)];
  const made = await openThread(page, lines);
  await turnOnSpokenReplies(page);
  await page.evaluate(() => {
    window.__voiceFake.refuseNextSpeech('not-allowed');
  });
  await ctx.timedTranscript(made.id, [...lines, timed('assistant', 'Waiting reply.', 2000)]);
  await expect(page.locator('#chat')).toContainText('Waiting reply.', { timeout: 15000 });
  const unlock = page.getByRole('button', { name: 'Tap to turn on spoken replies' });
  await expect(unlock).toBeVisible();
  await unlock.click();
  await expect(page.locator('.voice-speech-row')).toContainText('Reading short reply');
  expect((await spokenTexts(page)).filter((text) => text === 'Waiting reply.')).toHaveLength(2);
});

test('an unstarted speech keeps the queue single and cancels a late start', async ({ page }) => {
  clockBase = Date.now() + 60_000;
  const lines = [timed('human', 'Start', 0)];
  const made = await openThread(page, lines);
  await turnOnSpokenReplies(page);
  await page.evaluate(() => {
    window.__voiceFake.neverStart = true;
  });
  await ctx.timedTranscript(made.id, [
    ...lines,
    timed('assistant', 'First waiting reply.', 2000),
    timed('assistant', 'Second waiting reply.', 3000),
  ]);
  await expect(page.locator('#chat')).toContainText('Second waiting reply.', {
    timeout: 15000,
  });
  await expect.poll(() => spokenTexts(page)).toEqual([
    'First waiting reply.',
  ]);
  await page.waitForTimeout(2100);
  const unlock = page.getByRole('button', { name: 'Tap to turn on spoken replies' });
  await expect(unlock).toBeVisible();
  await page.evaluate(triggerLateStart);
  await expect(page.locator('.voice-speech-row')).toHaveCount(0);
  await expect(unlock).toBeVisible();
  expect(await speechCancelCount(page)).toBeGreaterThan(0);

  function triggerLateStart() {
    const entry = window.__voiceFake.speeches.find((speech) =>
      speech.text === 'First waiting reply.');
    entry.utterance.onstart();
  }
});

test('voice recognition never calls getUserMedia', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'safe capture');
  expect(await getUserMediaCount(page)).toBe(0);
});

test('one push to talk press starts exactly one recognition instance', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await pressShortcut(page);
  await page.waitForTimeout(240);
  await releaseShortcut(page);
  expect(await recognitionCount(page)).toBe(1);
});

test('the Spoken replies switch lives in the thread menu and is saved for this browser', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const toggle = page.getByRole('switch', { name: 'Spoken replies' });
  await expect(toggle).toBeHidden();
  await page.locator('#head-menu-toggle').click();
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await expect(toggle).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('voice-spoken'))).toBe('1');
});

async function openLongThread(page) {
  const made = await ctx.make({ cli: 'claude' });
  const start = Date.now() - 1_000_000;
  made.voiceLines = [
    ['human', 'Earlier question.', new Date(start + 70_000).toISOString()],
    ['assistant', 'Older compact reply.', new Date(start + 70_500).toISOString()],
  ];
  await ctx.timedTranscript(made.id, made.voiceLines);
  await ctx.patch(made.id, (thread) => {
    for (let index = 0; index < 130; index++) {
      const at = new Date(start + index * 1000).toISOString();
      thread.cards.push({ id: 'history-' + index, kind: 'needs', title: 'History ' + index,
        body: 'History', at, created_at: at, answered: true, resolved_by: 'user' });
    }
  });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#card-history-129')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  return made;
}

test('loading older history does not speak its newly drawn replies', async ({ page }) => {
  await setStorage(page, 'voice-spoken', '1');
  await openLongThread(page);
  await page.getByRole('button', { name: 'Load older messages' }).click();
  await expect(page.locator('#card-history-79')).toHaveCount(1);
  await expect(page.locator('#chat')).toContainText('Older compact reply.');
  expect(await spokenTexts(page)).toEqual([]);
});

test('a new reply on a long compact thread is spoken once', async ({ page }) => {
  const made = await openLongThread(page);
  await turnOnSpokenReplies(page);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect.poll(() => page.evaluate(() =>
    window.innerHeight + window.scrollY >= document.body.scrollHeight - 80)).toBe(true);
  await expect(page.locator('#jump-bottom')).toBeHidden();
  clockBase = Date.now() + 60_000;
  await ctx.timedTranscript(made.id, [...made.voiceLines, timed('human', 'Next question.', -1000),
    timed('assistant', 'A new compact reply.', 0)]);
  await expect.poll(() => spokenTexts(page), { timeout: 15000 }).toEqual(['A new compact reply.']);
  await page.evaluate(finishFakeSpeech);
  await page.waitForTimeout(1500);
  expect(await spokenTexts(page)).toEqual(['A new compact reply.']);
});

test('a new card on a long compact thread is announced once', async ({ page }) => {
  const made = await openLongThread(page);
  await turnOnSpokenReplies(page);
  const at = new Date(Date.now() + 60_000).toISOString();
  await ctx.patch(made.id, (thread) => {
    thread.cards.push({ id: 'new-compact', kind: 'needs', title: 'Compact attention',
      body: 'Please look', at, created_at: at });
  });
  await expect.poll(() => spokenTexts(page), { timeout: 15000 }).toEqual(
    ['A card needs you on screen: Compact attention']);
  await page.evaluate(finishFakeSpeech);
  await page.waitForTimeout(1500);
  expect(await spokenTexts(page)).toEqual(['A card needs you on screen: Compact attention']);
});

test('a mockup approval question is read without option letters', async ({ page }) => {
  const made = await openThread(page, [timed('human', 'Start', 0)]);
  const cards = await injectCards(page, made.id);
  await turnOnSpokenReplies(page);
  cards.push({ ...questionCard('mockup-voice', Date.now() + 1000), mockup_approval: true });
  await expect.poll(() => spokenTexts(page), { timeout: 15000 }).toContain(
    'Where should the reply go? Choices: In the browser In the hub Tap a choice on screen.');
});

test('a missing option label never speaks undefined', async ({ page }) => {
  const made = await openThread(page, [timed('human', 'Start', 0)]);
  const cards = await injectCards(page, made.id);
  await turnOnSpokenReplies(page);
  const card = questionCard('missing-label', Date.now() + 1000);
  card.options = [{ id: 'one' }];
  cards.push(card);
  await expect.poll(() => spokenTexts(page), { timeout: 15000 }).toContain(
    'Where should the reply go? Choices: A, Option 1 Tap a choice on screen.');
});

for (const scenario of [
  { name: 'lead-posted needs', kind: 'needs', extra: { system: false }, spoken: true },
  { name: 'app-posted needs', kind: 'needs', extra: { system: true }, spoken: false },
  { name: 'sudo', kind: 'sudo', extra: { state: 'waiting' }, spoken: true },
  { name: 'command', kind: 'command', extra: { state: 'waiting' }, spoken: true },
  { name: 'permit', kind: 'permit', extra: {}, spoken: true },
  { name: 'reach', kind: 'reach', extra: {}, spoken: true },
  { name: 'private_secret', kind: 'private_secret', extra: {}, spoken: true },
  { name: 'check with a broken step', kind: 'check', extra: { steps: [{ agent: 'broken' }] }, spoken: true },
  { name: 'check without a broken step', kind: 'check', extra: { steps: [] }, spoken: false },
]) {
  test('announcement for ' + scenario.name, async ({ page }) => {
    const made = await openThread(page, [timed('human', 'Start', 0)]);
    const cards = await injectCards(page, made.id);
    await turnOnSpokenReplies(page);
    const at = new Date(Date.now() + 1000).toISOString();
    cards.push({ id: 'scenario', kind: scenario.kind, title: 'Attention', at, created_at: at,
      ...scenario.extra });
    await expect(page.locator('#card-scenario')).toBeVisible({ timeout: 15000 });
    if (scenario.spoken) {
      await expect.poll(() => spokenTexts(page)).toEqual(['A card needs you on screen: Attention']);
    } else {
      expect(await spokenTexts(page)).toEqual([]);
    }
  });
}

test('hidden page cancels speech and clears its queue', async ({ page }) => {
  clockBase = Date.now() + 60_000;
  const lines = [timed('human', 'Start', 0)];
  const made = await openThread(page, lines);
  await turnOnSpokenReplies(page);
  await ctx.timedTranscript(made.id, [...lines, timed('assistant', 'First.', 1000),
    timed('assistant', 'Second.', 2000)]);
  await expect.poll(() => spokenTexts(page), { timeout: 15000 }).toEqual(['First.']);
  const before = await speechCancelCount(page);
  await hideDocument(page);
  expect(await speechCancelCount(page)).toBeGreaterThan(before);
  await page.evaluate(finishFakeSpeech);
  expect(await spokenTexts(page)).toEqual(['First.']);
});

test('detaching a listening composer stops recognition', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  const stopped = await page.evaluate(() => {
    const textarea = document.createElement('textarea');
    const host = document.createElement('div');
    host.append(textarea);
    document.body.append(host);
    const registration = window.WCVoice.attachComposer({ textarea, controlsHost: host,
      conversationRoot: host, submit() {}, showSwitch: false, isOpen: () => true });
    host.querySelector('.voice-mic').click();
    const recognition = window.__voiceFake.recognitions.at(-1);
    registration.detach();
    return recognition.stops;
  });
  expect(stopped).toBeTruthy();
});

test('captures the ready, listening, speaking, question and unavailable thread states', async ({
  page,
}, testInfo) => {
  test.skip(!process.env.VOICE_SHOTS_DIR, 'Set VOICE_SHOTS_DIR to capture comparison PNGs.');
  test.skip(testInfo.project.name !== 'chromium', 'Capture the comparison set in Chromium.');
  const shots = path.resolve(process.env.VOICE_SHOTS_DIR);
  await fs.mkdir(shots, { recursive: true });
  clockBase = Date.now() + 60_000;
  const lines = [timed('human', 'Could you outline the next step?', 0)];
  const made = await openThread(page, lines);
  const cards = await injectCards(page, made.id);
  const captures = [];

  await page.setViewportSize({ width: 390, height: 844 });
  captures.push(await capture(page, shots, 'thread-composer-ready-phone.png'));
  await page.setViewportSize({ width: 1280, height: 800 });
  captures.push(await capture(page, shots, 'thread-composer-ready-desktop.png'));
  await page.setViewportSize({ width: 390, height: 844 });

  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitPartial(page, 'I would start by checking the existing plan.');
  captures.push(await capture(page, shots, 'thread-listening-phone.png'));
  await emitFinal(page, 'I would start by checking the existing plan.');
  await page.getByRole('button', { name: 'Finish voice input' }).click();

  await turnOnSpokenReplies(page);
  await ctx.timedTranscript(made.id, [
    ...lines,
    timed('assistant', 'The next step is to confirm the plan and run the focused checks.', 2000),
  ]);
  await expect(page.locator('#chat')).toContainText('The next step is to confirm', {
    timeout: 15000,
  });
  await expect(page.locator('.voice-speech-row')).toContainText('Reading short reply');
  captures.push(await capture(page, shots, 'thread-speaking-phone.png'));
  await page.evaluate(finishFakeSpeech);

  cards.push(questionCard('question-capture', clockBase + 3000));
  await expect(page.locator('#card-question-capture')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.voice-speech-row')).toContainText('Reading question and choices');
  captures.push(await capture(page, shots, 'thread-question-reading-phone.png'));
  await page.getByRole('button', { name: 'Stop speaking' }).click();

  await page.getByRole('button', { name: 'Start voice input' }).click();
  await emitError(page, 'not-allowed');
  await expect(page.locator('.voice-note')).toContainText('Your browser blocked microphone access.');
  captures.push(await capture(page, shots, 'thread-mic-unavailable-phone.png'));
  console.log(JSON.stringify({ captures }));
});

test('captures popup composer and Settings Voice rows at phone size', async ({ page }, testInfo) => {
  test.skip(!process.env.VOICE_SHOTS_DIR, 'Set VOICE_SHOTS_DIR to capture comparison PNGs.');
  test.skip(testInfo.project.name !== 'chromium', 'Capture the comparison set in Chromium.');
  await page.setViewportSize({ width: 390, height: 844 });
  const assistantStatus = await page.evaluate(async () => {
    const saved = await fetch('/wheelchair/api/settings/preferences', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ assistant: 'on' }),
    });
    if (!saved.ok) throw new Error('assistant preference ' + saved.status);
    return (await (await fetch('/wheelchair/api/assistant')).json());
  });
  expect(assistantStatus.on).toBe(true);
  await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.wc-asst-float')).toBeVisible({ timeout: 30000 });
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel')).toBeVisible();
  await expect(page.locator('.wc-asst-box .voice-mic')).toBeVisible();
  const micSize = await page.locator('.wc-asst-box .voice-mic').evaluate(readSize);
  expect([micSize.width, micSize.height]).toEqual([36, 36]);
  await expect(page.locator('.wc-asst-panel .voice-toggle')).toHaveCount(0);
  const shots = path.resolve(process.env.VOICE_SHOTS_DIR);
  await fs.mkdir(shots, { recursive: true });
  const popupPath = await capture(page, shots, 'popup-composer-phone.png');
  await page.goto(`${ctx.server.url}/app/settings#you`);
  const voiceHeading = page.getByRole('heading', { name: 'Voice' });
  await expect(voiceHeading).toBeVisible();
  await voiceHeading.evaluate((heading) => {
    const top = heading.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, top - 65);
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= 390)).toBe(true);
  const settingsPath = await capture(page, shots, 'settings-voice-phone.png');
  console.log(JSON.stringify({ captures: [popupPath, settingsPath] }));
});

test('voice Settings rows save and reload browser-local preferences', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  await openVoiceSettings(page);
  const spoken = page.locator('.row-line').filter({ hasText: 'Spoken replies' });
  await spoken.getByRole('radio', { name: 'On' }).click();
  const review = page.locator('.row-line').filter({ hasText: 'Review before sending' });
  await review.getByRole('radio', { name: 'Off' }).click();
  const shortcut = page.locator('.row-line').filter({ hasText: 'Push-to-talk shortcut' });
  await shortcut.getByRole('button', { name: 'Change' }).click();
  await page.keyboard.press('Control+Alt+v');
  const voiceRow = page.locator('.row-line').filter({ hasText: /^Voice/ });
  await voiceRow.getByRole('combobox', { name: 'Voice' }).selectOption('');
  const speed = page.locator('.row-line').filter({ hasText: /^Speed/ });
  await speed.getByRole('combobox', { name: 'Speed' }).selectOption('1.25');
  await page.reload();
  await openVoiceSettings(page);
  await expect(page.locator('.row-line').filter({ hasText: 'Spoken replies' })
    .getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.row-line').filter({ hasText: 'Review before sending' })
    .getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.row-line').filter({ hasText: 'Push-to-talk shortcut' }))
    .toContainText('Ctrl+Alt+KeyV');
  await expect(page.getByRole('combobox', { name: 'Speed' })).toHaveValue('1.25');
  const values = await page.evaluate(() => Object.fromEntries(
    ['voice-spoken', 'voice-review', 'voice-shortcut', 'voice-voice', 'voice-rate']
      .map((key) => [key, localStorage.getItem(key)]),
  ));
  expect(values).toEqual({
    'voice-spoken': '1', 'voice-review': '0', 'voice-shortcut': 'Ctrl+Alt+KeyV',
    'voice-voice': '', 'voice-rate': '1.25',
  });
});

test('voice Settings refuses a shortcut without Ctrl Alt or Meta', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  await openVoiceSettings(page);
  const shortcut = page.locator('.row-line').filter({ hasText: 'Push-to-talk shortcut' });
  await shortcut.getByRole('button', { name: 'Change' }).click();
  await page.keyboard.press('Shift+a');
  await expect(page.locator('.note.bad')).toContainText(
    'Use Ctrl, Alt or Meta with one other key',
  );
  await expect(shortcut).toContainText('Ctrl+Shift+Space');
  expect(await page.evaluate(() => localStorage.getItem('voice-shortcut'))).toBeNull();
  await page.keyboard.press('Escape');
});

test('shortcut capture ignores bare modifiers until a regular key is pressed', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  await openVoiceSettings(page);
  const shortcut = page.locator('.row-line').filter({ hasText: 'Push-to-talk shortcut' });
  await shortcut.getByRole('button', { name: 'Change' }).click();
  for (const key of ['Control', 'Alt', 'Meta', 'Shift']) {
    await page.keyboard.press(key);
    await expect(page.locator('.note.bad')).toHaveCount(0);
  }
  await page.keyboard.press('a');
  await expect(page.locator('.note.bad')).toContainText(
    'Use Ctrl, Alt or Meta with one other key',
  );
  await expect(shortcut).toContainText('Ctrl+Shift+Space');
  await page.keyboard.press('Escape');
});

test('voice Settings replace malformed stored preferences with defaults', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  await page.evaluate(() => {
    localStorage.setItem('voice-spoken', 'garbage');
    localStorage.setItem('voice-review', 'garbage');
    localStorage.setItem('voice-shortcut', 'Shift+A');
    localStorage.setItem('voice-voice', 'missing-voice');
    localStorage.setItem('voice-rate', '1.6');
  });
  await openVoiceSettings(page);
  await expect(page.locator('.row-line').filter({ hasText: 'Spoken replies' })
    .getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.row-line').filter({ hasText: 'Review before sending' })
    .getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.row-line').filter({ hasText: 'Push-to-talk shortcut' }))
    .toContainText('Ctrl+Shift+Space');
  await expect(page.getByRole('combobox', { name: 'Voice' })).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Speed' })).toHaveValue('1');
});

test('voice Settings show defaults when this browser has no saved values', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  await page.evaluate(() => {
    ['voice-spoken', 'voice-review', 'voice-shortcut', 'voice-voice', 'voice-rate']
      .forEach((key) => localStorage.removeItem(key));
  });
  await openVoiceSettings(page);
  await expect(page.locator('.row-line').filter({ hasText: 'Spoken replies' })
    .getByRole('radio', { name: 'Off' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.row-line').filter({ hasText: 'Review before sending' })
    .getByRole('radio', { name: 'On' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.locator('.row-line').filter({ hasText: 'Push-to-talk shortcut' }))
    .toContainText('Ctrl+Shift+Space');
  await expect(page.getByRole('combobox', { name: 'Voice' })).toHaveValue('');
  await expect(page.getByRole('combobox', { name: 'Speed' })).toHaveValue('1');
});

test('voice Settings keep an in-range speed that is not a preset', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/settings`);
  await page.evaluate(() => localStorage.setItem('voice-rate', '1.1'));
  // The section link alone keeps the page that was drawn before the value was saved.
  await page.reload();
  await openVoiceSettings(page);
  const speed = page.getByRole('combobox', { name: 'Speed' });
  await expect(speed).toHaveValue('1.1');
  await expect(speed.locator('option').filter({ hasText: '1.1×' })).toHaveCount(1);
});

test('Settings Voice rows fit without horizontal overflow on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${ctx.server.url}/app/settings`);
  await openVoiceSettings(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= 390)).toBe(true);
});

test('popup composer mic matches its Send button and has no Spoken replies switch', { tag: '@firefox' }, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAssistantPopup(page);
  const mic = page.locator('.wc-asst-panel .voice-mic');
  for (const button of [mic, page.locator('.wc-asst-panel .wc-asst-send')]) {
    const size = await button.evaluate(readSize);
    expect([size.width, size.height]).toEqual([36, 36]);
  }
  await expect(page.locator('.wc-asst-panel .voice-toggle')).toHaveCount(0);
});

test('popup mic keeps dictated words in its own composer with review on', async ({ page }) => {
  await openAssistantPopup(page);
  const input = page.getByRole('textbox', { name: 'Message the assistant' });
  await page.locator('.wc-asst-panel .voice-mic').click();
  await expect(page.locator('.wc-asst-panel .voice-listening')).toHaveCSS('display', 'flex');
  await emitPartial(page, 'popup draft');
  await expect(input).toHaveValue('popup draft');
  await emitFinal(page, 'popup draft');
  await expect(input).toHaveValue('popup draft');
  await page.keyboard.press('Escape');
  expect(await countRequests(page, '/messages')).toBe(0);
});

test('Esc while listening in the popup discards the words and keeps the popup open', async ({ page }) => {
  await openAssistantPopup(page);
  const input = page.getByRole('textbox', { name: 'Message the assistant' });
  await page.locator('.wc-asst-panel .voice-mic').click();
  await emitPartial(page, 'discard me');
  await expect(input).toHaveValue('discard me');
  await page.keyboard.press('Escape');
  await expect(input).toHaveValue('');
  await expect(page.locator('.wc-asst-panel')).toBeVisible();
  await expect(page.locator('.wc-asst-panel .voice-listening')).toBeHidden();
  expect(await countRequests(page, '/messages')).toBe(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('.wc-asst-panel')).toBeHidden();
});

test('closing the popup while listening stops the mic and keeps the words', async ({ page }) => {
  await openAssistantPopup(page);
  await setStorage(page, 'voice-review', '0');
  const input = page.getByRole('textbox', { name: 'Message the assistant' });
  await page.locator('.wc-asst-panel .voice-mic').click();
  await emitPartial(page, 'keep these');
  await page.locator('.wc-asst-panel').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.wc-asst-panel')).toBeHidden();
  expect(await page.evaluate(() => {
    const recognition = window.__voiceFake.recognitions.at(-1);
    return recognition.stops || recognition.aborts;
  })).toBeTruthy();
  expect(await countRequests(page, '/messages')).toBe(0);
  await page.locator('.wc-asst-float').click();
  await expect(input).toHaveValue('keep these');
  await expect(page.locator('.wc-asst-panel .voice-listening')).toBeHidden();
});

test('popup dictation with review off sends one assistant message', async ({ page }) => {
  await openAssistantPopup(page);
  await setStorage(page, 'voice-review', '0');
  const request = page.waitForRequest((entry) =>
    entry.method() === 'POST' && entry.url().endsWith('/messages'));
  const mic = page.locator('.wc-asst-panel .voice-mic');
  await mic.click();
  await emitFinal(page, 'send popup words');
  await mic.click();
  expect((await request).postDataJSON()).toEqual({ text: 'send popup words' });
  await expect.poll(() => countRequests(page, '/messages')).toBe(1);
});

test('popup shortcut starts one recognition in the open popup composer', async ({ page }) => {
  await openAssistantPopup(page);
  await pressShortcut(page);
  await expect(page.locator('.wc-asst-panel .voice-listening')).toBeVisible();
  expect(await recognitionCount(page)).toBe(1);
  await emitPartial(page, 'shortcut words');
  await expect(page.getByRole('textbox', { name: 'Message the assistant' }))
    .toHaveValue('shortcut words');
  await page.keyboard.press('Escape');
});

test('one shortcut with the thread composer focused uses the thread composer', async ({ page }) => {
  await openThreadWithPopup(page);
  const threadInput = page.locator('#msg');
  const popupInput = page.locator('.wc-asst-panel .wc-asst-input');
  await threadInput.focus();
  await pressShortcut(page);
  await expect(page.locator('#composer .voice-listening')).toBeVisible();
  expect(await recognitionCount(page)).toBe(1);
  await emitPartial(page, 'thread focused words');
  await emitFinal(page, 'thread focused words');
  await page.waitForTimeout(220);
  await releaseShortcut(page);
  await expect(threadInput).toHaveValue('thread focused words');
  await expect(popupInput).toHaveValue('');
  expect(await recognitionCount(page)).toBe(1);
});

test('one shortcut with the popup composer focused uses the popup composer', async ({ page }) => {
  await openThreadWithPopup(page);
  const threadInput = page.locator('#msg');
  const popupInput = page.locator('.wc-asst-panel .wc-asst-input');
  await popupInput.focus();
  await pressShortcut(page);
  await expect(page.locator('.wc-asst-panel .voice-listening')).toBeVisible();
  expect(await recognitionCount(page)).toBe(1);
  await emitPartial(page, 'popup focused words');
  await emitFinal(page, 'popup focused words');
  await page.waitForTimeout(220);
  await releaseShortcut(page);
  await expect(popupInput).toHaveValue('popup focused words');
  await expect(threadInput).toHaveValue('');
  expect(await recognitionCount(page)).toBe(1);
});

test('one shortcut with focus on the page uses the open popup composer', async ({ page }) => {
  await openThreadWithPopup(page);
  const threadInput = page.locator('#msg');
  const popupInput = page.locator('.wc-asst-panel .wc-asst-input');
  await page.evaluate(() => {
    const active = document.activeElement;
    if (active && active !== document.body) active.blur();
    document.body.tabIndex = -1;
    document.body.focus();
  });
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
  await pressShortcut(page);
  await expect(page.locator('.wc-asst-panel .voice-listening')).toBeVisible();
  expect(await recognitionCount(page)).toBe(1);
  await emitPartial(page, 'page focused words');
  await emitFinal(page, 'page focused words');
  await page.waitForTimeout(220);
  await releaseShortcut(page);
  await expect(popupInput).toHaveValue('page focused words');
  await expect(threadInput).toHaveValue('');
  expect(await recognitionCount(page)).toBe(1);
});

test('shortcut starts nothing on a non-thread page until its popup is open', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/threads`);
  await pressShortcut(page);
  await releaseShortcut(page);
  expect(await recognitionCount(page)).toBe(0);
  await openAssistantPopup(page);
  await pressShortcut(page);
  await expect(page.locator('.wc-asst-panel .voice-listening')).toBeVisible();
  await emitPartial(page, 'popup shortcut draft');
  await emitFinal(page, 'popup shortcut draft');
  await page.waitForTimeout(220);
  await releaseShortcut(page);
  await expect(page.getByRole('textbox', { name: 'Message the assistant' }))
    .toHaveValue('popup shortcut draft');
  expect(await recognitionCount(page)).toBe(1);
});

test('popup speaks only replies added after open and stays quiet while closed', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/threads`);
  await setStorage(page, 'voice-spoken', '1');
  const status = await getAssistantStatus(page);
  await ctx.timedTranscript(status.thread, [
    timed('human', 'Initial prompt', 0),
    timed('assistant', 'Old reply', 1),
  ]);
  let omitNewReplyId = false;
  await page.route((url) => isChatPoll(url, status.thread), async (route) => {
    const { response, json } = await fetchUnconditionalChat(route);
    if (omitNewReplyId) {
      for (const item of json.items || []) {
        if (item.type === 'assistant' && item.text === 'New reply after opening') delete item.id;
      }
    }
    await fulfillChatJson(route, response, json);
  });
  await openAssistantPopup(page, status);
  const chat = page.locator('.wc-asst-convo');
  await expect(chat).toContainText('Old reply');
  expect(await spokenTexts(page)).toEqual([]);
  omitNewReplyId = true;
  await ctx.timedTranscript(status.thread, [
    timed('human', 'Initial prompt', 0),
    timed('assistant', 'Old reply', 1),
    timed('assistant', 'New reply after opening', 2),
  ]);
  await expect.poll(() => spokenTexts(page)).toEqual(['New reply after opening']);
  const reply = chat.locator('.wc-asst-answer').filter({ hasText: 'New reply after opening' });
  await expect(reply).toHaveAttribute('data-voice-key', /.+/);
  expect(await reply.getAttribute('data-message-id')).toBeNull();
  await expect(reply.locator('.voice-speech-row')).toBeVisible();
  await expect(page.locator('.wc-asst-panel .voice-speech-row'))
    .toContainText('Reading short reply');
  await page.keyboard.press('Escape');
  await ctx.timedTranscript(status.thread, [
    timed('human', 'Initial prompt', 0),
    timed('assistant', 'Old reply', 1),
    timed('assistant', 'New reply after opening', 2),
    timed('assistant', 'Reply while closed', 3),
  ]);
  await page.waitForTimeout(2300);
  expect(await spokenTexts(page)).toEqual(['New reply after opening']);
});

test('popup reopening baselines replies that arrived while closed', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/threads`);
  await setStorage(page, 'voice-spoken', '1');
  const status = await getAssistantStatus(page);
  const initial = [timed('human', 'Initial prompt', 0), timed('assistant', 'Old reply', 1)];
  await ctx.timedTranscript(status.thread, initial);
  await openAssistantPopup(page, status);
  await expect(page.locator('.wc-asst-convo')).toContainText('Old reply');
  expect(await spokenTexts(page)).toEqual([]);

  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.wc-asst-panel')).toBeHidden();
  await ctx.timedTranscript(status.thread, [...initial, timed('assistant', 'While closed', 2)]);
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-convo')).toContainText('While closed');
  await expect.poll(() => spokenTexts(page)).toEqual([]);

  await ctx.timedTranscript(status.thread, [...initial,
    timed('assistant', 'While closed', 2), timed('assistant', 'After reopening', 3)]);
  await expect.poll(() => spokenTexts(page)).toEqual(['After reopening']);
  await page.evaluate(finishFakeSpeech);
  await page.waitForTimeout(150);
  expect(await spokenTexts(page)).toEqual(['After reopening']);
});

test('popup mic does not fill or submit a question card own-words box', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/threads`);
  await setStorage(page, 'voice-spoken', '1');
  const status = await getAssistantStatus(page);
  const question = questionCard('popup-question', Date.now() + 5000);
  let publish = false;
  await page.route((url) => isChatPoll(url, status.thread), async (route) => {
    const { response, json } = await fetchUnconditionalChat(route);
    json.cards = publish ? [...(json.cards || []), question] : (json.cards || []);
    await fulfillChatJson(route, response, json);
  });
  await openAssistantPopup(page, status);
  await page.waitForTimeout(500);
  publish = true;
  await expect(page.locator('.wc-asst-panel [data-card="popup-question"]')).toBeVisible();
  await expect(page.locator('.wc-asst-panel .voice-speech-row'))
    .toContainText('Reading question and choices');
  await expect.poll(() => page.evaluate(() =>
    window.__voiceFake.speeches.at(-1)?.text || '',
  )).toContain('A, In the browser');
  const ownWords = page.locator('.wc-asst-panel [data-card="popup-question"] textarea');
  await page.locator('.wc-asst-panel .voice-mic').click();
  await emitFinal(page, 'voice belongs in composer');
  await expect(page.getByRole('textbox', { name: 'Message the assistant' }))
    .toHaveValue('voice belongs in composer');
  await expect(ownWords).toHaveValue('');
  expect(await countRequests(page, '/cards/popup-question/press')).toBe(0);
  await page.keyboard.press('Escape');
});

test('the assistant popup does not call getUserMedia', async ({ page }) => {
  await openAssistantPopup(page);
  expect(await getUserMediaCount(page)).toBe(0);
});

test('window blur stops a shortcut session but keeps a mic tap session', async ({ page }) => {
  await openThread(page, [timed('human', 'Start', 0)]);
  await page.locator('#composer .voice-mic').click();
  await expect(page.locator('.voice-listening')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('.voice-listening')).toBeVisible();
  await page.keyboard.press('Escape');
  await pressShortcut(page);
  await expect(page.locator('.voice-listening')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(page.locator('.voice-listening')).toBeHidden();
});

test('Stop speaking moves to the composer when its reply anchor is removed', async ({ page }) => {
  await setStorage(page, 'voice-spoken', '1');
  await openThread(page, [timed('human', 'Question', 0), timed('assistant', 'A reply', 1)]);
  await page.evaluate(() => {
    const anchor = document.querySelector('.bubble.assistant');
    window.WCVoice.speakReply('A short reply.', anchor);
    window.WCVoice.speakReply('A queued reply.', anchor);
  });
  await expect(page.locator('.bubble.assistant .voice-stop-speaking')).toBeVisible();
  await page.locator('.bubble.assistant').evaluate((anchor) => {
    anchor.remove();
    window.WCVoice.refresh();
  });
  const stop = page.locator('#composer .voice-stop-speaking');
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(page.locator('.voice-stop-speaking')).toHaveCount(0);
  expect(await page.evaluate(() => window.__voiceFake.cancelCalls)).toBeGreaterThan(0);
  await page.waitForTimeout(150);
  expect(await spokenTexts(page)).toEqual(['A short reply.']);
});

test('popup redraw keeps Stop speaking attached to the active reply', async ({ page }) => {
  await page.goto(`${ctx.server.url}/app/threads`);
  await setStorage(page, 'voice-spoken', '1');
  const status = await getAssistantStatus(page);
  const initial = [timed('human', 'Initial prompt', 0), timed('assistant', 'Old reply', 1)];
  await ctx.timedTranscript(status.thread, initial);
  await openAssistantPopup(page, status);
  await expect(page.locator('.wc-asst-convo')).toContainText('Old reply');
  expect(await spokenTexts(page)).toEqual([]);

  let omitReplyIds = false;
  await page.route((url) => isChatPoll(url, status.thread), async (route) => {
    const { response, json } = await fetchUnconditionalChat(route);
    if (omitReplyIds) {
      for (const item of json.items || []) {
        if (item.type === 'assistant' && item.text === 'Speaking reply') delete item.id;
      }
    }
    await fulfillChatJson(route, response, json);
  });
  omitReplyIds = true;
  await ctx.timedTranscript(status.thread, [...initial, timed('assistant', 'Speaking reply', 2)]);
  await expect.poll(() => spokenTexts(page)).toEqual(['Speaking reply']);
  const activeReply = page.locator('.wc-asst-answer').filter({ hasText: 'Speaking reply' });
  await expect(activeReply.locator('.voice-stop-speaking')).toBeVisible();

  await ctx.timedTranscript(status.thread, [...initial, timed('assistant', 'Speaking reply', 2),
    timed('assistant', 'Queued reply', 3)]);
  await expect(page.locator('.wc-asst-convo')).toContainText('Queued reply');
  const rebuiltReply = page.locator('.wc-asst-answer').filter({ hasText: 'Speaking reply' });
  const stop = rebuiltReply.getByRole('button', { name: 'Stop speaking' });
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(page.locator('.voice-stop-speaking')).toHaveCount(0);
  await page.waitForTimeout(150);
  expect(await spokenTexts(page)).toEqual(['Speaking reply']);
  expect(await page.evaluate(() => window.__voiceFake.cancelCalls)).toBeGreaterThan(0);
});

async function openVoiceSettings(page) {
  await page.goto(`${ctx.server.url}/app/settings#you`);
  await expect(page.getByRole('heading', { name: 'Voice' })).toBeVisible();
}

async function openAssistantPopup(page) {
  const status = await getAssistantStatus(page);
  expect(status.on).toBe(true);
  await page.goto(`${ctx.server.url}/app/threads`);
  await expect(page.locator('.wc-asst-float')).toBeVisible();
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel .voice-mic')).toBeVisible();
  return status.thread;
}

async function openThreadWithPopup(page) {
  await page.goto(`${ctx.server.url}/app/threads`);
  await getAssistantStatus(page);
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, [timed('human', 'Start', 0)]);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#msg')).toBeEnabled({ timeout: 15000 });
  await expect(page.locator('.wc-asst-float')).toBeVisible();
  await page.locator('.wc-asst-float').click();
  await expect(page.locator('.wc-asst-panel .voice-mic')).toBeVisible();
  return made;
}

async function getAssistantStatus(page) {
  return page.evaluate(async () => {
    await fetch('/wheelchair/api/settings/preferences', {
      method: 'PUT', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ assistant: 'on' }),
    });
    return (await (await fetch('/wheelchair/api/assistant')).json());
  });
}

async function installVoiceFakes(page, options = {}) {
  await page.addInitScript(installFakesInPage, {
    recognition: options.recognition !== false,
    speech: options.speech !== false,
  });
}

function installFakesInPage(options) {
  const fake = {
    recognitions: [],
    speeches: [],
    getUserMediaCalls: 0,
    cancelCalls: 0,
    speaking: false,
    neverStart: false,
    nextSpeechError: '',
    refuseNextSpeech: function refuseNextSpeech(error) {
      this.nextSpeechError = error || 'not-allowed';
    },
    finishSpeech: function finishSpeech() {
      const active = this.speeches.filter((entry) =>
        entry.started && !entry.ended && !entry.cancelled);
      this.speaking = false;
      active.forEach(finishUtterance);
    },
  };
  window.__voiceFake = fake;
  window.__messagesSent = 0;
  const originalFetch = window.fetch.bind(window);
  window.fetch = trackFetch;

  function trackFetch(input, init) {
    const url = typeof input === 'string' ? input : input.url;
    if (/\/messages(?:\?|$)/.test(url)) window.__messagesSent += 1;
    return originalFetch(input, init);
  }

  class FakeRecognition {
    constructor() {
      this.starts = 0;
      this.stops = 0;
      this.aborts = 0;
      this.ended = false;
      fake.recognitions.push(this);
    }

    start() {
      this.starts += 1;
    }

    stop() {
      this.stops += 1;
      window.setTimeout(endRecognition, 0, this);
    }

    abort() {
      this.aborts += 1;
      window.setTimeout(endRecognition, 0, this);
    }

    emitPartial(text) {
      sendResult(this, text, false);
    }

    emitFinal(text) {
      sendResult(this, text, true);
    }

    emitError(error) {
      if (this.onerror) this.onerror({ error });
    }

    emitEnd() {
      endRecognition(this);
    }
  }

  function sendResult(recognition, text, isFinal) {
    if (!recognition.onresult) return;
    const alternative = { transcript: text };
    const result = [alternative];
    result.isFinal = isFinal;
    recognition.onresult({ resultIndex: 0, results: [result] });
  }

  function endRecognition(recognition) {
    if (recognition.ended) return;
    recognition.ended = true;
    if (recognition.onend) recognition.onend();
  }

  class FakeUtterance {
    constructor(text) {
      this.text = text;
      this.rate = 1;
      this.volume = 1;
      this.voice = null;
    }
  }

  function finishUtterance(entry) {
    entry.ended = true;
    if (entry.utterance.onend) entry.utterance.onend();
  }

  const synthesis = {
    speak: recordSpeech,
    cancel: cancelSpeech,
    getVoices: getVoices,
  };

  function recordSpeech(utterance) {
    const entry = {
      utterance,
      text: utterance.text,
      started: false,
      ended: false,
      cancelled: false,
    };
    fake.speeches.push(entry);
    const error = fake.nextSpeechError;
    fake.nextSpeechError = '';
    if (error) {
      window.setTimeout(refuseSpeech, 0, entry, error);
    } else if (!fake.neverStart) {
      window.setTimeout(startSpeech, 0, entry);
    }
  }

  function refuseSpeech(entry, error) {
    if (!entry.cancelled && entry.utterance.onerror) entry.utterance.onerror({ error });
  }

  function startSpeech(entry) {
    if (entry.cancelled || entry.ended) return;
    entry.started = true;
    fake.speaking = true;
    if (entry.utterance.onstart) entry.utterance.onstart();
  }

  function cancelSpeech() {
    fake.cancelCalls += 1;
    fake.speeches.forEach(markCancelled);
    fake.speaking = false;
  }

  function markCancelled(entry) {
    if (!entry.ended) entry.cancelled = true;
  }

  function getVoices() {
    return [];
  }

  if (options.recognition) {
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: FakeRecognition,
    });
    Object.defineProperty(window, 'webkitSpeechRecognition', {
      configurable: true,
      value: undefined,
    });
  } else {
    delete window.SpeechRecognition;
    delete window.webkitSpeechRecognition;
  }
  Object.defineProperty(window, 'SpeechSynthesisUtterance', {
    configurable: true,
    value: FakeUtterance,
  });
  if (options.speech) {
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: synthesis,
    });
  } else {
    delete window.speechSynthesis;
  }
  Object.defineProperty(synthesis, 'speaking', {
    configurable: true,
    get: function readSpeaking() {
      return fake.speaking;
    },
  });
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: countGetUserMedia,
    },
  });

  function countGetUserMedia() {
    fake.getUserMediaCalls += 1;
    return Promise.resolve({});
  }
}

async function turnOnSpokenReplies(page) {
  const menu = page.locator('#head-menu-toggle');
  await menu.click();
  await page.getByRole('switch', { name: 'Spoken replies' }).click();
  await menu.click();
}

async function openThread(page, lines) {
  const made = await ctx.make({ cli: 'claude' });
  await ctx.timedTranscript(made.id, lines);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#msg')).toBeEnabled({ timeout: 15000 });
  return made;
}

function timed(type, text, offset) {
  const base = clockBase || Date.now() - 120_000;
  return [type, text, new Date(base + offset).toISOString()];
}

async function pressShortcut(page) {
  await page.keyboard.down('Control');
  await page.keyboard.down('Shift');
  await page.keyboard.down('Space');
}

async function releaseShortcut(page) {
  await page.keyboard.up('Space');
  await page.keyboard.up('Shift');
  await page.keyboard.up('Control');
}

async function emitPartial(page, text) {
  await page.evaluate(sendPartial, text);
}

function sendPartial(text) {
  window.__voiceFake.recognitions.at(-1).emitPartial(text);
}

async function replaceWord(page, from, to) {
  const message = page.locator('#msg');
  await message.focus();
  await message.evaluate((box, word) => {
    const at = box.value.indexOf(word);
    box.setSelectionRange(at, at + word.length);
  }, from);
  await page.keyboard.insertText(to);
}

async function emitResults(page, phrases) {
  await page.evaluate((list) => {
    const results = list.map(([transcript, isFinal]) => Object.assign([{ transcript }], { isFinal }));
    // Like a browser, point at the first phrase that is new or still changing.
    const recognition = window.__voiceFake.recognitions.at(-1);
    const resultIndex = recognition.finished || 0;
    recognition.finished = list.filter(([, isFinal]) => isFinal).length;
    recognition.onresult({ resultIndex, results });
  }, phrases);
}

async function emitFinal(page, text) {
  await page.evaluate(sendFinal, text);
}

function sendFinal(text) {
  window.__voiceFake.recognitions.at(-1).emitFinal(text);
}

async function emitError(page, error) {
  await page.evaluate(sendError, error);
}

function sendError(error) {
  window.__voiceFake.recognitions.at(-1).emitError(error);
}

async function recognitionCount(page) {
  return page.evaluate(() => window.__voiceFake.recognitions.length);
}

async function recognitionAborts(page) {
  return page.evaluate(() => window.__voiceFake.recognitions.at(-1).aborts);
}

async function setStorage(page, key, value) {
  await page.evaluate(setLocalStorage, { key, value });
}

function setLocalStorage(input) {
  localStorage.setItem(input.key, input.value);
}

async function countRequests(page, suffix) {
  return page.evaluate(() => window.__messagesSent || 0);
}

function requestIsMessage(request) {
  return request.url().endsWith('/messages');
}

function readSize(element) {
  const rect = element.getBoundingClientRect();
  return { width: rect.width, height: rect.height };
}

async function spokenTexts(page) {
  return page.evaluate(() => window.__voiceFake.speeches
    .map((entry) => entry.text)
    .filter((text) => Boolean(text)));
}

async function speechCancelCount(page) {
  return page.evaluate(() => window.__voiceFake.cancelCalls);
}

function finishFakeSpeech() {
  window.__voiceFake.finishSpeech();
}

async function getUserMediaCount(page) {
  return page.evaluate(() => window.__voiceFake.getUserMediaCalls);
}

async function hideDocument(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      value: 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

async function injectCards(page, id) {
  const cards = [];
  await page.route((url) => isChatPoll(url, id), decorateChat);
  return cards;

  async function decorateChat(route) {
    const { response, json } = await fetchUnconditionalChat(route);
    json.cards = [...(json.cards || []), ...cards];
    await fulfillChatJson(route, response, json);
  }
}

function questionCard(id, time) {
  const at = new Date(time).toISOString();
  return {
    id,
    kind: 'question',
    question: 'Where should the reply go?',
    at,
    created_at: at,
    options: [
      { id: 'browser', label: 'In the browser' },
      { id: 'hub', label: 'In the hub' },
    ],
    answered: false,
    system: false,
  };
}

async function capture(page, directory, name) {
  const target = path.join(directory, name);
  await page.screenshot({ path: target, fullPage: false });
  return target;
}
