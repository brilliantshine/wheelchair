'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { thread } = require('./helpers/app.js');
const { isChatPoll, startWorld, signIn, fetchUnconditionalChat, fulfillChatJson } = require('./helpers/app-threads-world');
const { makeTempSync } = require('../../test-support/run-dir');
const guard = require('../pages/credential-guard.js');

const TEST_BEARER = 'Bearer TestOnly-Q7mN2xR9bT4cP6vL';
const REAL_GH = 'ghp_9876543210ZyXwVuTsRqPoNmLkJiHg';
const DUMMY_AWS = 'AKIAIOSFODNN7EXAMPLE';
const PLACEHOLDER_BEARER = 'Bearer placeholder-token-for-documentation';

const SCREENSHOT_DIR = process.env.WC_SHOT_DIR || makeTempSync('wc-private-secret-shots-');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

function makePrivateCard(id, state, extra = {}) {
  const now = Date.now();
  return {
    id,
    kind: 'private_secret',
    at: new Date(now).toISOString(),
    data: {
      tool_id: 'invoice-sync',
      revision: 'rev-1',
      why: 'STRIPE_API_KEY for invoice-sync',
      operation_id: 'list-invoices',
      state,
      tool_label: 'invoice-sync',
      machine: 'workstation',
      origin: 'api.stripe.com',
      operation_label: 'GET /v1/invoices',
      expires_at: now + 3600_000,
      ...(state === 'waiting' ? { code: '7K4M-9P2X' } : {}),
      ...(state === 'supplied' ? { grant_expires_at: now + 8 * 3600_000 } : {}),
      ...extra,
    },
  };
}

let ctx;
test.beforeAll(async () => {
  ctx = await startWorld({ allowReset: true });
});
test.afterAll(async () => {
  await ctx?.close();
});

test.describe('private_secret card and credential guarding', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test.beforeEach(async ({ page }) => {
    await ctx.reset();
    await signIn(page, ctx);
  });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  test('1 CJS and browser credential guard detect credential formats and ignore placeholder or ordinary text', async ({ page }) => {
    expect(guard.containsCredential(TEST_BEARER)).toBe(true);
    expect(guard.containsCredential(REAL_GH)).toBe(true);
    expect(guard.containsCredential(DUMMY_AWS)).toBe(false);
    expect(guard.containsCredential(PLACEHOLDER_BEARER)).toBe(false);
    expect(guard.containsCredential('Please check invoice sync on billing')).toBe(false);
    expect(guard.stripCredentials(`keep this ${TEST_BEARER} and end`)).toBe('keep this [credential removed] and end');

    const made = await ctx.make({ cli: 'claude' });
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const browserCheck = await page.evaluate(({ real, dummy, plain }) => {
      const g = window.wcCredentialGuard;
      return {
        defined: Boolean(g),
        real: g.containsCredential(real),
        dummy: g.containsCredential(dummy),
        plain: g.containsCredential(plain),
        stripped: g.stripCredentials(`prefix ${real} suffix`),
      };
    }, { real: TEST_BEARER, dummy: DUMMY_AWS, plain: 'normal draft text' });
    expect(browserCheck).toEqual({
      defined: true,
      real: true,
      dummy: false,
      plain: false,
      stripped: 'prefix [credential removed] suffix',
    });
  });

  test('2 mobile thread renders blocked, expired, waiting request cards and handles copy/decline/talk without broker URLs', { tag: '@firefox' }, async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    const cards = [
      makePrivateCard('card-blocked', 'refused', {
        tool_id: 'custom-webhook',
        tool_label: 'custom-webhook',
        origin: 'api.unknown-vendor.example',
        operation_label: 'POST /hooks',
        machine: undefined,
        reason_code: 'approval_required',
        reason: 'Approve this destination on your trusted private-entry page before collecting a secret.',
      }),
      makePrivateCard('card-expired', 'expired'),
      makePrivateCard('card-waiting', 'waiting', { machine: undefined }),
    ];
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = cards;
      body.thread = {
        ...body.thread,
        export: { ok: false, reason: 'Private secret request is still open.' },
      };
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });
    const sentPresses = [];
    await page.route(`**/api/threads/${made.id}/cards/*/press`, async (route) => {
      sentPresses.push({ url: route.request().url(), body: route.request().postDataJSON() });
      await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });

    const isChromium = testInfo.project.name === 'chromium';
    if (isChromium) {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    } else {
      await page.addInitScript(() => {
        window.__copiedText = null;
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (text) => { window.__copiedText = text; } },
          configurable: true,
        });
      });
    }

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const waiting = page.locator('#card-card-waiting');
    await expect(waiting).toBeVisible();
    await expect(waiting).toHaveAttribute('data-state', 'waiting');
    await expect(waiting.locator('.req-code')).toHaveText('7K4M-9P2X');
    await expect(waiting.locator('a[href^="https://"]')).toHaveCount(0);

    const blocked = page.locator('#card-card-blocked');
    await expect(blocked).toHaveAttribute('data-state', 'refused');
    await expect(blocked.locator('.badge')).toHaveText('Needs owner approval');
    await expect(blocked.locator('.blocked-dest')).toHaveText('custom-webhook · api.unknown-vendor.example · POST /hooks');

    const expired = page.locator('#card-card-expired');
    await expect(expired).toHaveAttribute('data-state', 'expired');
    await expect(expired.locator('.badge')).toHaveText('Expired (1h)');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);

    // On mobile, suppress per-card lead avatar rows for private cards and duplicate inline #export-reason,
    // while keeping the exact export reason in the More > Export menu.
    await expect(page.locator('#chat > .lead-by')).toHaveCount(3);
    const hiddenLeadRows = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#chat > .lead-by')).every((el) => getComputedStyle(el).display === 'none')
    );
    expect(hiddenLeadRows).toBe(true);
    await expect(page.locator('#export-reason')).toBeHidden();
    await page.locator('.head-menu-toggle').click();
    const menuReason = page.locator('.export-menu-reason');
    await expect(menuReason).toBeVisible();
    await expect(menuReason).toHaveText('Private secret request is still open.');
    await page.locator('.head-menu-toggle').click();

    // All three cards' headings and actions must fit inside the 390x844 initial viewport without clipping,
    // and adjacent cards must have 10px gaps.
    const fit = await page.evaluate(() => {
      const headRect = document.querySelector('#head').getBoundingClientRect();
      const compRect = document.querySelector('#composer').getBoundingClientRect();
      const blockedCard = document.querySelector('#card-card-blocked').getBoundingClientRect();
      const expiredCard = document.querySelector('#card-card-expired').getBoundingClientRect();
      const waitingCard = document.querySelector('#card-card-waiting').getBoundingClientRect();
      const blockedEyebrow = document.querySelector('#card-card-blocked .eyebrow').getBoundingClientRect();
      const blockedBadge = document.querySelector('#card-card-blocked .badge').getBoundingClientRect();
      const expiredEyebrow = document.querySelector('#card-card-expired .eyebrow').getBoundingClientRect();
      const actionBtns = Array.from(document.querySelectorAll('#card-card-waiting .actions button'));
      const talkRect = actionBtns[2].getBoundingClientRect();
      return {
        headBottom: headRect.bottom,
        compTop: compRect.top,
        gapBlockedExpired: Math.round((expiredCard.top - blockedCard.bottom) * 10) / 10,
        gapExpiredWaiting: Math.round((waitingCard.top - expiredCard.bottom) * 10) / 10,
        blockedTop: blockedEyebrow.top,
        badgeTop: blockedBadge.top,
        expiredTop: expiredEyebrow.top,
        talkBottom: talkRect.bottom,
      };
    });
    expect(Math.abs(fit.gapBlockedExpired - 10)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.gapExpiredWaiting - 10)).toBeLessThanOrEqual(1);
    expect(fit.blockedTop).toBeGreaterThanOrEqual(fit.headBottom - 1);
    expect(fit.badgeTop).toBeGreaterThanOrEqual(fit.headBottom - 1);
    expect(fit.expiredTop).toBeGreaterThanOrEqual(fit.headBottom - 1);
    expect(fit.talkBottom).toBeLessThanOrEqual(fit.compTop + 1);

    const shotPath = path.join(SCREENSHOT_DIR, `thread-request-mobile-${testInfo.project.name}.png`);
    await page.screenshot({ path: shotPath });
    expect(fs.existsSync(shotPath)).toBe(true);

    await waiting.getByRole('button', { name: 'Copy request code' }).click();
    await expect(waiting.getByRole('button', { name: 'Copied' })).toBeVisible();
    if (isChromium) {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('7K4M-9P2X');
    } else {
      expect(await page.evaluate(() => window.__copiedText)).toBe('7K4M-9P2X');
    }

    await Promise.all([
      page.waitForResponse((res) => res.url().includes(`/api/threads/${made.id}/cards/`) && res.url().endsWith('/press')),
      waiting.getByRole('button', { name: 'Decline' }).click(),
    ]);
    await Promise.all([
      page.waitForResponse((res) => res.url().includes(`/api/threads/${made.id}/cards/`) && res.url().endsWith('/press')),
      waiting.getByRole('button', { name: 'Talk about it' }).click(),
    ]);
    expect(sentPresses.map((p) => p.body)).toEqual([{ action: 'decline' }, { action: 'talk' }]);
  });

  test('3 supplied status card, existing post-exposure warning, and pre-send composer prevention are distinct', { tag: '@firefox' }, async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    const t0 = Date.now();
    const tHuman = new Date(t0 - 2000).toISOString();
    const tRep = new Date(t0 - 1000).toISOString();
    const cards = [
      { ...makePrivateCard('card-supplied', 'supplied'), at: new Date(t0 - 3000).toISOString() },
      {
        ...makePrivateCard('card-replacement', 'waiting', {
          code: 'R9Q2-4M8V',
          replaces_exposed_key: true,
          machine: undefined,
        }),
        at: tRep,
      },
    ];
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = cards;
      body.items = [
        { type: 'human', id: 'h1', at: tHuman, text: `Here is the webhook key: ${REAL_GH}` },
        { type: 'assistant', id: 'a1', at: new Date(t0 - 1500).toISOString(), text: 'I will set that up once you share it privately.' },
      ];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    if (testInfo.project.name !== 'chromium') {
      await page.addInitScript(() => {
        window.__copiedText = null;
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (text) => { window.__copiedText = text; } },
          configurable: true,
        });
      });
    } else {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    }

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const supplied = page.locator('#card-card-supplied');
    await expect(supplied).toHaveAttribute('data-state', 'supplied');
    await expect(supplied.locator('.badge')).toHaveText('Supplied · status only');
    await expect(supplied).toContainText('Available up to 8h, or until restart/removal.');
    await expect(supplied.locator('.req-code')).toHaveCount(0);

    // Normal author row for ordinary assistant message remains visible on mobile.
    const visibleAuthorRows = await page.evaluate(() =>
      Array.from(document.querySelectorAll('#chat > .lead-by')).filter((el) => getComputedStyle(el).display !== 'none').length
    );
    expect(visibleAuthorRows).toBe(1);

    // Post-exposure warning for existing exposed chat item with correlated replacement row
    const postWarn = page.locator('.warning-card');
    await expect(postWarn).toBeVisible();
    await expect(postWarn.locator('.eyebrow')).toHaveText('Secret detected in chat');
    await expect(postWarn).toContainText('left the key out of its reply, though chat history still holds what was sent — rotate it if you can.');
    await expect(postWarn.locator('.dest-pill')).toContainText('invoice-sync · api.stripe.com · GET /v1/invoices');
    await expect(postWarn.locator('.code-tag')).toHaveText('R9Q2-4M8V');
    await expect(postWarn.getByRole('button', { name: 'Copy request code' })).toBeVisible();
    await expect(page.locator('.card-private_secret#card-card-replacement')).toHaveCount(0);

    // Pre-send composer prevention pauses draft, clears raw match, and shows approved placeholder
    const msg = page.locator('#msg');
    await msg.fill(`Use this key ${TEST_BEARER} for billing`);
    const draftWarn = page.locator('#composer-cred-warn');
    await expect(draftWarn).toBeVisible();
    await expect(draftWarn).toContainText('Looks like an API key — not saved as draft');
    await expect(msg).toHaveValue('');
    await expect(msg).toHaveAttribute('placeholder', 'Draft paused before sending…');
    await expect(page.locator('#send')).toBeDisabled();

    // Preserve the surrounding draft while keeping the credential out of storage.
    const savedDraft = await page.evaluate((tid) => localStorage.getItem('wc-draft:thread:' + tid), made.id);
    expect(savedDraft).toBe('Use this key [credential removed] for billing');

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    const warningBounds = await postWarn.boundingBox();
    const headerBounds = await page.locator('#head').boundingBox();
    const composerBounds = await page.locator('#composer').boundingBox();
    expect(warningBounds.y).toBeGreaterThanOrEqual(headerBounds.y + headerBounds.height);
    expect(warningBounds.y + warningBounds.height).toBeLessThan(composerBounds.y);

    const shotPath = path.join(SCREENSHOT_DIR, `thread-after-warning-mobile-${testInfo.project.name}.png`);
    await page.screenshot({ path: shotPath });
    expect(fs.existsSync(shotPath)).toBe(true);

    // Shared Copy request code action on warning card
    await postWarn.getByRole('button', { name: 'Copy request code' }).click();
    await expect(postWarn.getByRole('button', { name: 'Copied' })).toBeVisible();
    if (testInfo.project.name === 'chromium') {
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('R9Q2-4M8V');
    } else {
      expect(await page.evaluate(() => window.__copiedText)).toBe('R9Q2-4M8V');
    }

    // Request private entry preserves surrounding nonsensitive text + guidance and restores normal send
    const sentMessages = [];
    await page.route(`**/api/threads/${made.id}/messages`, async (route) => {
      sentMessages.push(route.request().postDataJSON());
      await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });
    await draftWarn.getByRole('button', { name: 'Request private entry' }).click();
    await expect(draftWarn).toBeHidden();
    const cleaned = await msg.inputValue();
    expect(cleaned).toContain('Use this key');
    expect(cleaned).toContain('for billing');
    expect(cleaned).toContain('Please request private entry for this tool.');
    expect(cleaned).not.toContain(TEST_BEARER);
    await expect(msg).not.toHaveAttribute('placeholder', 'Draft paused before sending…');
    await expect(page.locator('#send')).toBeEnabled();
    await page.locator('#send').click();
    await expect.poll(() => sentMessages.length).toBe(1);
    expect(sentMessages[0].text).toContain('Use this key');
    expect(sentMessages[0].text).not.toContain(TEST_BEARER);

    // Dismissing post-exposure warning hides it
    await expect(msg).toHaveValue('');
    await expect(page.locator('#send')).toBeEnabled();
    await postWarn.getByRole('button', { name: 'Dismiss' }).click();
    await expect(postWarn).toBeHidden();
    await expect(page.locator('.card-private_secret#card-card-replacement')).toBeVisible();
  });

  test('3b historical supplied card omits current availability and replacement correlates only most recent preceding warning', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const t0 = Date.now();
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [
        {
          ...makePrivateCard('card-hist-supplied', 'supplied', { grant_expires_at: undefined }),
          at: new Date(t0 - 5000).toISOString(),
        },
        {
          ...makePrivateCard('card-unrelated', 'waiting', { code: 'UNRL-1111' }),
          at: new Date(t0 - 2500).toISOString(),
        },
        {
          ...makePrivateCard('card-rep-settled', 'supplied', { replaces_exposed_key: true, grant_expires_at: undefined }),
          at: new Date(t0 - 1500).toISOString(),
        },
        {
          ...makePrivateCard('card-rep-active', 'waiting', { code: 'R9Q2-4M8V', replaces_exposed_key: true }),
          at: new Date(t0 - 1000).toISOString(),
        },
      ];
      body.items = [
        { type: 'human', id: 'h0', at: new Date(t0 - 4000).toISOString(), text: `First key: ${REAL_GH}` },
        { type: 'human', id: 'h1', at: new Date(t0 - 2000).toISOString(), text: `Second key: ${TEST_BEARER}` },
      ];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const histSupplied = page.locator('#card-card-hist-supplied');
    await expect(histSupplied.locator('.badge')).toHaveText('Supplied · status only');
    await expect(histSupplied).not.toContainText('Available up to 8h');

    const warnings = page.locator('.warning-card');
    await expect(warnings).toHaveCount(2);
    // Earlier exposed message gets no replacement row, no code, and no lead-reply claim
    await expect(warnings.nth(0).locator('.dest-pill')).toHaveCount(0);
    await expect(warnings.nth(0).getByRole('button', { name: 'Copy request code' })).toHaveCount(0);
    await expect(warnings.nth(0)).not.toContainText('left the key out of');
    await expect(warnings.nth(0)).not.toContainText('invoice-sync');
    await expect(warnings.nth(0)).toContainText('Chat history still holds what was sent — rotate that key if you can, and use a private secret request instead of pasting keys in chat.');
    // Most recent preceding exposed message gets the active waiting replacement row and lead statement
    await expect(warnings.nth(1)).toContainText('left the key out of its reply, though chat history still holds what was sent — rotate it if you can.');
    await expect(warnings.nth(1).locator('.code-tag')).toHaveText('R9Q2-4M8V');
    await expect(warnings.nth(1).getByRole('button', { name: 'Copy request code' })).toBeVisible();
  });

  test('3c paused draft preserves safe edits and multiple credential detections across reload, Clear box, and legacy drafts', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const sentMessages = [];
    await page.route(`**/api/threads/${made.id}/messages`, async (route) => {
      sentMessages.push(route.request().postDataJSON());
      await route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ ok: true }) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const msg = page.locator('#msg');
    const sendBtn = page.locator('#send');
    const draftWarn = page.locator('#composer-cred-warn');

    // First detection pauses composer, clears raw value, shows paused placeholder, saves scrubbed text
    await msg.fill(`First context ${TEST_BEARER} before pause`);
    await expect(draftWarn).toBeVisible();
    await expect(msg).toHaveValue('');
    await expect(msg).toHaveAttribute('placeholder', 'Draft paused before sending…');
    await expect(sendBtn).toBeDisabled();

    // Safe edit while paused is recorded immediately in storage
    await msg.fill('Safe edit while paused');
    await expect(draftWarn).toBeVisible();
    await expect(sendBtn).toBeDisabled();
    let stored = await page.evaluate((tid) => ({
      draft: localStorage.getItem('wc-draft:thread:' + tid),
      paused: localStorage.getItem('wc-draft-paused:thread:' + tid),
    }), made.id);
    expect(stored.draft).toBe('First context [credential removed] before pause\n\nSafe edit while paused');
    expect(stored.paused).toContain('Safe edit while paused');
    expect(stored.draft).not.toContain(TEST_BEARER);
    expect(stored.paused).not.toContain(TEST_BEARER);

    // Reload preserves paused state, warning, disabled send, safe edit in input, and scrubbed draft
    await page.reload();
    await expect(draftWarn).toBeVisible();
    await expect(msg).toHaveValue('Safe edit while paused');
    await expect(msg).toHaveAttribute('placeholder', 'Draft paused before sending…');
    await expect(sendBtn).toBeDisabled();

    // Second detection with safe text appended between merges new scrubbed content without losing earlier chunks
    const beforeSecond = await msg.inputValue();
    await msg.fill(`${beforeSecond}\n\nSecond context ${REAL_GH} after reload`);
    await expect(msg).toHaveValue('');
    await expect(draftWarn).toBeVisible();

    stored = await page.evaluate((tid) => ({
      draft: localStorage.getItem('wc-draft:thread:' + tid),
      paused: localStorage.getItem('wc-draft-paused:thread:' + tid),
    }), made.id);
    expect(stored.draft).toBe('First context [credential removed] before pause\n\nSafe edit while paused\n\nSecond context [credential removed] after reload');
    expect(stored.draft).not.toContain(TEST_BEARER);
    expect(stored.draft).not.toContain(REAL_GH);
    expect(stored.paused).not.toContain(TEST_BEARER);
    expect(stored.paused).not.toContain(REAL_GH);

    // Request private entry merges all scrubbed chunks cleanly, restores send, and omits raw keys
    await draftWarn.getByRole('button', { name: 'Request private entry' }).click();
    await expect(draftWarn).toBeHidden();
    const cleaned = await msg.inputValue();
    expect(cleaned).toBe(stored.draft + '\n\nPlease request private entry for this tool.');
    expect(cleaned).not.toContain(TEST_BEARER);
    expect(cleaned).not.toContain(REAL_GH);
    await expect(sendBtn).toBeEnabled();
    await sendBtn.click();
    await expect.poll(() => sentMessages.length).toBe(1);
    expect(sentMessages[0].text).toBe(cleaned);

    // Indented content, blank lines, and legitimate repeated paragraphs are preserved verbatim across reload and Request private entry
    const formattedInput = `Error log\n\n    worker A\n\nRetry\n\nRetry\n\n${TEST_BEARER}\n\nkept safe suffix`;
    const expectedScrubbed = 'Error log\n\n    worker A\n\nRetry\n\nRetry\n\n[credential removed]\n\nkept safe suffix';
    const expectedResumed = expectedScrubbed + '\n\nPlease request private entry for this tool.';
    await msg.fill(formattedInput);
    await expect(draftWarn).toBeVisible();
    await expect(msg).toHaveValue('');
    stored = await page.evaluate((tid) => ({
      draft: localStorage.getItem('wc-draft:thread:' + tid),
      paused: localStorage.getItem('wc-draft-paused:thread:' + tid),
    }), made.id);
    expect(stored.draft).toBe(expectedScrubbed);
    await page.reload();
    await expect(draftWarn).toBeVisible();
    await expect(sendBtn).toBeDisabled();
    stored = await page.evaluate((tid) => ({
      draft: localStorage.getItem('wc-draft:thread:' + tid),
      paused: localStorage.getItem('wc-draft-paused:thread:' + tid),
    }), made.id);
    expect(stored.draft).toBe(expectedScrubbed);
    await draftWarn.getByRole('button', { name: 'Request private entry' }).click();
    await expect(draftWarn).toBeHidden();
    await expect(msg).toHaveValue(expectedResumed);
    await expect(sendBtn).toBeEnabled();

    // Clear box clears paused state across storage and UI
    await msg.fill(`Temp key ${TEST_BEARER} here`);
    await expect(draftWarn).toBeVisible();
    await draftWarn.getByRole('button', { name: 'Clear box' }).click();
    await expect(draftWarn).toBeHidden();
    await expect(msg).toHaveValue('');
    await expect(msg).not.toHaveAttribute('placeholder', 'Draft paused before sending…');
    stored = await page.evaluate((tid) => ({
      draft: localStorage.getItem('wc-draft:thread:' + tid),
      paused: localStorage.getItem('wc-draft-paused:thread:' + tid),
    }), made.id);
    expect(stored.draft).toBeNull();
    expect(stored.paused).toBeNull();

    // A newer plain draft from another view supersedes the paused record.
    await msg.fill(`Older context ${TEST_BEARER}`);
    await expect(draftWarn).toBeVisible();
    await page.evaluate((tid) => {
      localStorage.setItem('wc-draft:thread:' + tid, 'Legacy ordinary draft text');
    }, made.id);
    await page.reload();
    await expect(draftWarn).toBeHidden();
    await expect(msg).toHaveValue('Legacy ordinary draft text');
    await expect(sendBtn).toBeEnabled();
  });

  test('4 free-text question card answer, assistant popup, New thread with attachments, and saved idea editor block credentials', async ({ page }) => {
    // 4a: Question card own-words box + Assistant popup
    const made = await ctx.make({ cli: 'claude' });
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [{
        id: 'q1',
        kind: 'question',
        at: new Date().toISOString(),
        question: 'Which environment?',
        options: [{ id: 'a', label: 'Production', consequence: 'Uses prod' }],
      }];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const ownTa = page.locator('#card-q1 .own-words textarea');
    const ownBtn = page.locator('#card-q1 .own-words button', { hasText: 'Send answer' });
    await ownTa.fill(TEST_BEARER);
    await expect(page.locator('#card-q1 .own-words .draft-warn')).toBeVisible();
    await expect(ownBtn).toBeDisabled();
    await page.locator('#card-q1 .own-words .draft-warn button', { hasText: 'Clear box' }).click();
    await expect(ownTa).toHaveValue('');

    // 4b: Assistant popup composer + popup question free-text answer
    await page.route('**/api/assistant', (route) => route.fulfill({
      status: 200, contentType: 'application/json', body: JSON.stringify({ on: true, thread: 'asst-1' }),
    }));
    await page.route('**/api/threads/asst-1/chat', (route) => route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        thread: { id: 'asst-1', assistant: true, sessions: [{ name: 's1', live: true, role: 'lead' }] },
        items: [],
        cards: [{
          id: 'aq1',
          kind: 'question',
          at: new Date().toISOString(),
          question: 'Need a note?',
          options: [],
        }],
        queued: 0,
      }),
    }));
    await page.goto(`${ctx.server.url}/app/threads`);
    await page.locator('.wc-asst-float').click();
    const popupInput = page.locator('.wc-asst-compose textarea.wc-asst-input');
    await popupInput.fill(`secret: ${REAL_GH}`);
    await expect(page.locator('.wc-asst-panel .wc-asst-cred-warn').first()).toBeVisible();
    await expect(page.locator('.wc-asst-compose button.wc-asst-send')).toBeDisabled();
    const popupSaved = await page.evaluate(() => localStorage.getItem('wc-draft:thread:asst-1'));
    expect(popupSaved).toBe('secret: [credential removed]');

    const popupAnswer = page.locator('.wc-asst-own-words textarea');
    await popupAnswer.fill(TEST_BEARER);
    await expect(page.locator('.wc-asst-own-words .wc-asst-cred-warn')).toBeVisible();
    await expect(page.locator('.wc-asst-own-words button', { hasText: 'Send answer' })).toBeDisabled();

    // 4c: New thread with attachments blocks creation and upload
    ctx.machine.projects = { found: [{ name: 'alpha', path: '/home/fake/code/alpha' }] };
    let threadCreates = 0;
    await page.route('**/api/threads', async (route) => {
      if (route.request().method() === 'POST') threadCreates++;
      await route.continue();
    });
    await page.goto(`${ctx.server.url}/app/new`);
    await page.locator('#attachment-input').setInputFiles({ name: 'note.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
    await page.locator('#nt-message').fill(`init ${TEST_BEARER}`);
    await expect(page.locator('#nt-cred-warn')).toBeVisible();
    await expect(page.locator('#nt-go')).toBeDisabled();
    await expect(page.locator('#nt-save')).toBeDisabled();
    const newDraft = await page.evaluate(() => localStorage.getItem('wc-draft:new-thread'));
    expect(newDraft).toBe('init [credential removed]');
    expect(threadCreates).toBe(0);

    // 4d: Saved idea (stub) editor blocks saving credentials in title or text
    const stub = await thread(ctx, { project: '/home/fake/code/alpha', stub: true, message: 'Original text' });
    await page.goto(`${ctx.server.url}/app/thread?id=${stub.id}`);
    await page.locator('#stub-open').getByRole('button', { name: 'Edit' }).click();
    await page.locator('#stub-edit-text').fill(`Saved idea with ${REAL_GH}`);
    await expect(page.locator('#stub-open .draft-warn')).toBeVisible();
    await page.locator('#stub-open').getByRole('button', { name: 'Save' }).click();
    await expect(page.locator('#stub-open .card-error')).toContainText('Looks like an API key');
  });

  test('5 renders unavailable, cancelling, cancelled, refused, unconfirmed, and retracted states without codes', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const cards = [
      makePrivateCard('c-unavail', 'unavailable', { reason: 'Broker offline' }),
      makePrivateCard('c-cancelling', 'cancelling'),
      makePrivateCard('c-cancelled', 'cancelled'),
      makePrivateCard('c-refused', 'refused', { reason: 'Stale revision' }),
      makePrivateCard('c-unconfirmed', 'unconfirmed', { reason: 'Restarted before outcome' }),
      { ...makePrivateCard('c-retracted', 'waiting'), retracted_at: new Date().toISOString(), retracted_note: 'Lead retracted' },
    ];
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = cards;
      body.thread = {
        ...body.thread,
        export: { ok: false, reason: 'Private secret request is still open.' },
      };
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('#card-c-unavail .badge')).toHaveText('Unavailable');
    await expect(page.locator('#card-c-unavail')).toContainText('Broker offline');
    await expect(page.locator('#card-c-cancelling .badge')).toHaveText('Cancelling…');
    await expect(page.locator('#card-c-cancelled .badge')).toHaveText('Cancelled');
    await expect(page.locator('#card-c-refused .badge')).toHaveText('Refused');
    await expect(page.locator('#card-c-unconfirmed .badge')).toHaveText('Unconfirmed');
    await expect(page.locator('#card-c-retracted .badge')).toHaveText('Withdrawn');
    await expect(page.locator('.req-code')).toHaveCount(0);
  });

  async function setupClipboardAndOpenSpy(page, testInfo) {
    const isChromium = testInfo.project.name === 'chromium';
    if (isChromium) {
      await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    }
    await page.addInitScript((useMockClipboard) => {
      window.__opened = [];
      window.open = (url, target, features) => {
        window.__opened.push({ url, target, features });
        return { closed: false, opener: null };
      };
      if (useMockClipboard) {
        window.__copiedText = null;
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: async (text) => { window.__copiedText = text; } },
          configurable: true,
        });
      }
    }, !isChromium);
  }

  async function readCopiedText(page, testInfo) {
    if (testInfo.project.name === 'chromium') {
      return page.evaluate(() => navigator.clipboard.readText());
    }
    return page.evaluate(() => window.__copiedText);
  }

  test('6 [req 1] setup starts empty with machine/browser scope, normalizes HTTPS, persists across reload, opens root only with noopener noreferrer, and ignores card URLs', async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    await setupClipboardAndOpenSpy(page, testInfo);
    const card = makePrivateCard('card-req1', 'waiting', {
      machine: 'workstation',
      origin: 'api.stripe.com',
      code: '7K4M-9P2X',
      url: 'https://evil-card-url.example/steal',
      private_entry_url: 'https://evil-private-entry.example/steal',
      entry_url: 'https://evil-entry-url.example/steal',
    });
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [card];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const box = page.locator('#card-card-req1');
    await expect(box).toBeVisible();
    await expect(box.locator('a[href]')).toHaveCount(0);
    await expect(box.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
    await expect(box.getByRole('button', { name: 'Set up private entry' })).toBeVisible();

    await box.getByRole('button', { name: 'Set up private entry' }).click();
    const form = box.locator('form');
    await expect(form).toBeVisible();
    await expect(form).toContainText('workstation');
    await expect(form).toContainText('This browser only');
    const urlInput = form.getByLabel('Exact HTTPS address');
    await expect(urlInput).toHaveValue('');

    await urlInput.fill('HTTPS://WORKSTATION.TAIL1234.TS.NET:8444/');
    await form.getByRole('button', { name: 'Save address' }).click();

    await expect(form).toBeHidden();
    await expect(box).toContainText('https://workstation.tail1234.ts.net:8444');
    await expect(box).toContainText('Saved in this browser for workstation');
    await expect(box.locator('a[href]')).toHaveCount(0);
    const openBtn = box.getByRole('button', { name: 'Open private entry' });
    await expect(openBtn).toBeVisible();

    await page.reload();
    await expect(box).toContainText('https://workstation.tail1234.ts.net:8444');
    await expect(box.getByRole('button', { name: 'Open private entry' })).toBeVisible();
    await expect(box.locator('a[href]')).toHaveCount(0);

    await box.getByRole('button', { name: 'Open private entry' }).click();
    const opened = await page.evaluate(() => window.__opened);
    expect(opened).toHaveLength(1);
    expect(opened[0].url).toMatch(/^https:\/\/workstation\.tail1234\.ts\.net:8444\/?$/);
    expect(opened[0].url).not.toContain('7K4M-9P2X');
    expect(opened[0].url).not.toContain('api.stripe.com');
    expect(opened[0].url).not.toContain('evil-');
    expect(opened[0].target).toBe('_blank');
    expect(String(opened[0].features || '')).toContain('noopener');
    expect(String(opened[0].features || '')).toContain('noreferrer');

    await box.getByRole('button', { name: 'Copy request code' }).click();
    await expect(box.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await readCopiedText(page, testInfo)).toBe('7K4M-9P2X');
  });

  test('7 [req 2] setup, edit, and remove never send typed or saved addresses to Wheelchair during actions or subsequent polls', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const observed = [];
    page.on('request', (req) => {
      observed.push({ url: req.url(), body: req.postData() || '' });
    });
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [makePrivateCard('card-req2', 'waiting', { machine: 'workstation' })];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const box = page.locator('#card-card-req2');
    await box.getByRole('button', { name: 'Set up private entry' }).click();
    await box.getByLabel('Exact HTTPS address').fill('https://canary-never-send.tail9999.ts.net:8444');
    await box.getByRole('button', { name: 'Save address' }).click();
    await expect(box.getByRole('button', { name: 'Open private entry' })).toBeVisible();

    await box.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
    await box.getByLabel('Exact HTTPS address').fill('https://canary-edited.tail9999.ts.net:8444');
    await box.getByRole('button', { name: 'Save address' }).click();
    await expect(box).toContainText('https://canary-edited.tail9999.ts.net:8444');

    // Wait for at least one poll after save
    await page.waitForResponse((res) => isChatPoll(res.url(), made.id), { timeout: 6000 });

    await box.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
    await box.getByRole('button', { name: 'Remove' }).click();
    await expect(box.getByRole('button', { name: 'Set up private entry' })).toBeVisible();

    // Wait for at least one poll after remove
    await page.waitForResponse((res) => isChatPoll(res.url(), made.id), { timeout: 6000 });

    const leaked = observed.filter((r) =>
      r.url.includes('canary-') || r.url.includes('tail9999.ts.net') ||
      r.body.includes('canary-') || r.body.includes('tail9999.ts.net')
    );
    expect(leaked).toEqual([]);
  });

  test('8 [req 3] edit prefills saved origin, preserves draft and focus across rerender, cancel retains prior, save replaces, remove affects only exact machine', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    let pollVersion = 1;
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [
        makePrivateCard('card-ws', 'waiting', { machine: 'workstation', code: 'WS11-1111' }),
        makePrivateCard('card-other', 'waiting', { machine: 'other-box', code: 'OT22-2222' }),
      ];
      body.items = [{ type: 'assistant', id: `a-${pollVersion}`, at: new Date().toISOString(), text: `Poll v${pollVersion}` }];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const cardWs = page.locator('#card-card-ws');
    const cardOther = page.locator('#card-card-other');

    // Save both machines
    await cardWs.getByRole('button', { name: 'Set up private entry' }).click();
    await cardWs.getByLabel('Exact HTTPS address').fill('https://ws-one.tail1234.ts.net:8444');
    await cardWs.getByRole('button', { name: 'Save address' }).click();

    await cardOther.getByRole('button', { name: 'Set up private entry' }).click();
    await cardOther.getByLabel('Exact HTTPS address').fill('https://other-box.tail1234.ts.net:8444');
    await cardOther.getByRole('button', { name: 'Save address' }).click();

    // Edit prefills and preserves draft + focus across normal poll rerender
    await cardWs.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
    const input = cardWs.getByLabel('Exact HTTPS address');
    await expect(input).toHaveValue('https://ws-one.tail1234.ts.net:8444');
    await input.focus();
    await input.fill('https://ws-draft.tail1234.ts.net:9443');
    await expect(input).toBeFocused();

    pollVersion = 2;
    await page.waitForResponse((res) => isChatPoll(res.url(), made.id), { timeout: 6000 });
    await expect(page.locator('#chat')).toContainText('Poll v2');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('https://ws-draft.tail1234.ts.net:9443');

    // Cancel retains prior value
    await cardWs.getByRole('button', { name: 'Cancel' }).click();
    await expect(cardWs).toContainText('https://ws-one.tail1234.ts.net:8444');

    // Save replaces only workstation
    await cardWs.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
    await cardWs.getByLabel('Exact HTTPS address').fill('https://ws-two.tail1234.ts.net:9443');
    await cardWs.getByRole('button', { name: 'Save address' }).click();
    await expect(cardWs).toContainText('https://ws-two.tail1234.ts.net:9443');
    await expect(cardOther).toContainText('https://other-box.tail1234.ts.net:8444');

    // Remove affects only workstation
    await cardWs.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
    await cardWs.getByRole('button', { name: 'Remove' }).click();
    await expect(cardWs.getByRole('button', { name: 'Set up private entry' })).toBeVisible();
    await expect(cardOther).toContainText('https://other-box.tail1234.ts.net:8444');
    await expect(cardOther.getByRole('button', { name: 'Open private entry' })).toBeVisible();
  });

  test('9 [req 4] per-browser isolation, exact recorded machine keys (hub and hostname, no fallback), old waiting cards work, missing identity keeps fallback', async ({ page, browser }) => {
    const made = await ctx.make({ cli: 'claude' });
    const oldAt = new Date(Date.now() - 3 * 24 * 3600_000).toISOString();
    const cards = [
      { ...makePrivateCard('card-hub', 'waiting', { machine: 'hub', code: 'HUB1-1111' }), at: oldAt },
      makePrivateCard('card-hearth', 'waiting', { machine: 'hearth', code: 'HRT2-2222' }),
      makePrivateCard('card-alias', 'waiting', { machine: 'hearth-alias', code: 'ALS3-3333' }),
      makePrivateCard('card-missing', 'waiting', { machine: undefined, code: 'MIS4-4444' }),
    ];
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.thread = { ...body.thread, machine: 'hearth' };
      body.cards = cards;
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const cardHub = page.locator('#card-card-hub');
    const cardHearth = page.locator('#card-card-hearth');
    const cardAlias = page.locator('#card-card-alias');
    const cardMissing = page.locator('#card-card-missing');

    // Save hub and hearth separately
    await cardHub.getByRole('button', { name: 'Set up private entry' }).click();
    await cardHub.getByLabel('Exact HTTPS address').fill('https://hub-entry.tail1234.ts.net:8444');
    await cardHub.getByRole('button', { name: 'Save address' }).click();

    await cardHearth.getByRole('button', { name: 'Set up private entry' }).click();
    await cardHearth.getByLabel('Exact HTTPS address').fill('https://hearth-entry.tail1234.ts.net:8444');
    await cardHearth.getByRole('button', { name: 'Save address' }).click();

    await expect(cardHub).toContainText('https://hub-entry.tail1234.ts.net:8444');
    await expect(cardHearth).toContainText('https://hearth-entry.tail1234.ts.net:8444');
    // Alias machine does not fall back to thread.machine ('hearth') or 'hub'
    await expect(cardAlias.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
    await expect(cardAlias.getByRole('button', { name: 'Set up private entry' })).toBeVisible();
    // Missing machine keeps copy/bookmark fallback and hides enrollment/open
    await expect(cardMissing.getByRole('button', { name: 'Copy request code' })).toBeVisible();
    await expect(cardMissing).toContainText('bookmark');
    await expect(cardMissing.getByRole('button', { name: 'Set up private entry' })).toHaveCount(0);
    await expect(cardMissing.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);

    // Separate browser context has no enrollment
    const otherContext = await browser.newContext();
    try {
      const otherPage = await otherContext.newPage();
      await signIn(otherPage, ctx);
      await otherPage.route((url) => isChatPoll(url, made.id), async (route) => {
        const { response: res, json: body } = await fetchUnconditionalChat(route);
        body.thread = { ...body.thread, machine: 'hearth' };
        body.cards = cards;
        await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
      });
      await otherPage.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await expect(otherPage.locator('#card-card-hub').getByRole('button', { name: 'Set up private entry' })).toBeVisible();
      await expect(otherPage.locator('#card-card-hub').getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
      await expect(otherPage.locator('#card-card-hearth').getByRole('button', { name: 'Set up private entry' })).toBeVisible();
    } finally {
      await otherContext.close();
    }
  });

  test('10 [req 5] rejects invalid typed and stored origins, handles unavailable storage locally, and allows custom HTTPS port', async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    await setupClipboardAndOpenSpy(page, testInfo);
    const card = makePrivateCard('card-req5', 'waiting', { machine: 'workstation' });
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response, json } = await fetchUnconditionalChat(route);
      json.cards = [card];
      await fulfillChatJson(route, response, json);
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const box = page.locator('#card-card-req5');
    await box.getByRole('button', { name: 'Set up private entry' }).click();
    const form = box.locator('form');
    const urlInput = form.getByLabel('Exact HTTPS address');
    const saveBtn = form.getByRole('button', { name: 'Save address' });

    const invalidInputs = [
      'http://workstation.tail1234.ts.net:8444',
      'https://workstation.tail1234.ts.net:8444/entry',
      'https://workstation.tail1234.ts.net:8444/./',
      'https://workstation.tail1234.ts.net:8444/../',
      'https://workstation.tail1234.ts.net:8444/%2e/',
      'https://workstation.tail1234.ts.net:8444/%2f',
      'https://workstation.tail1234.ts.net:8444/?',
      'https://workstation.tail1234.ts.net:8444/#',
      'https://user@workstation.tail1234.ts.net:8444',
      'https://@workstation.tail1234.ts.net:8444',
      'https://user:pass@workstation.tail1234.ts.net:8444',
      'https://work station.tail1234.ts.net:8444',
      'https://workstation.tail1234.ts.net:8444/ a',
      'https://',
      'https://:8444',
      'https://workstation.tail1234.ts.net:99999',
      'https://workstation.tail1234.ts.net:0',
      'https://workstation.tail1234.ts.net:abc',
    ];

    for (const bad of invalidInputs) {
      await urlInput.fill(bad);
      await saveBtn.click();
      await expect(form).toBeVisible();
      await expect(box.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
      await expect(box.locator('.card-error, [role="alert"], .setup-error').first()).toBeVisible();
    }

    // Custom HTTPS port works
    const keysBefore = await page.evaluate(() => Object.keys(localStorage));
    await urlInput.fill('https://workstation.tail1234.ts.net:9443/');
    await saveBtn.click();
    await expect(form).toBeHidden();
    await expect(box).toContainText('https://workstation.tail1234.ts.net:9443');
    await box.getByRole('button', { name: 'Open private entry' }).click();
    const opened = await page.evaluate(() => window.__opened);
    expect(opened[0].url).toMatch(/^https:\/\/workstation\.tail1234\.ts\.net:9443\/?$/);

    // Discover the storage key written by saving and test corrupt/invalid stored data
    const keysAfter = await page.evaluate(() => Object.keys(localStorage));
    const enrollmentKey = keysAfter.find((k) => !keysBefore.includes(k) && !k.startsWith('wc-draft'));
    expect(enrollmentKey).toBeTruthy();

    for (const corrupt of [
      'not-json',
      'https://workstation.tail1234.ts.net:8444/?',
      'https://workstation.tail1234.ts.net:8444/..',
      'https://user@workstation.tail1234.ts.net:8444',
      'https://workstation.tail1234.ts.net:8444/#',
      'https://workstation.tail1234.ts.net:8444/%2e/',
      JSON.stringify({ workstation: 'https://workstation.tail1234.ts.net:8444' }),
    ]) {
      await page.evaluate(([k, v]) => localStorage.setItem(k, v), [enrollmentKey, corrupt]);
      await page.reload();
      await expect(box.getByRole('button', { name: 'Set up private entry' })).toBeVisible();
      await expect(box.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
    }

    // Unavailable storage: throwing setItem shows local error; throwing getItem falls back safely
    await page.evaluate(() => {
      Storage.prototype.setItem = () => { throw new DOMException('QuotaExceededError'); };
    });
    await box.getByRole('button', { name: 'Set up private entry' }).click();
    await box.getByLabel('Exact HTTPS address').fill('https://workstation.tail1234.ts.net:9443');
    await box.getByRole('button', { name: 'Save address' }).click();
    await expect(box.locator('.card-error, [role="alert"], .setup-error').first()).toBeVisible();
    await expect(box.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);

    await page.addInitScript(() => {
      Storage.prototype.getItem = () => { throw new DOMException('SecurityError'); };
    });
    await page.reload();
    await expect(box.getByRole('button', { name: 'Copy request code' })).toBeVisible();
    await expect(box.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
  });

  test('11 [req 6] terminal, withdrawn, cancelling, expired, unavailable, archived, frozen, and historic cases have no address actions; open form closes at deadline', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    let threadExtra = {};
    let cards = [
      makePrivateCard('c-supplied', 'supplied'),
      { ...makePrivateCard('c-withdrawn', 'waiting'), retracted_at: new Date().toISOString() },
      makePrivateCard('c-cancelling', 'cancelling'),
      makePrivateCard('c-expired', 'expired'),
      makePrivateCard('c-unavail', 'unavailable'),
      makePrivateCard('c-blocked', 'blocked'),
      makePrivateCard('c-cancelled', 'cancelled'),
      makePrivateCard('c-refused', 'refused'),
      makePrivateCard('c-unconfirmed', 'unconfirmed'),
      makePrivateCard('c-no-deadline', 'waiting', { expires_at: undefined }),
      makePrivateCard('c-past-deadline', 'waiting', { expires_at: Date.now() - 1000 }),
    ];
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = cards;
      body.thread = { ...body.thread, ...threadExtra };
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    for (const id of ['c-supplied', 'c-withdrawn', 'c-cancelling', 'c-expired', 'c-unavail', 'c-blocked', 'c-cancelled', 'c-refused', 'c-unconfirmed', 'c-no-deadline', 'c-past-deadline']) {
      const card = page.locator(`#card-${id}`);
      await expect(card).toBeVisible();
      await expect(card.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
      await expect(card.getByRole('button', { name: 'Set up private entry' })).toHaveCount(0);
      await expect(card.getByRole('button', { name: /Edit or remove sign-in address/ })).toHaveCount(0);
    }

    // Archived and frozen threads hide/disable address actions
    cards = [makePrivateCard('c-active-arch', 'waiting')];
    threadExtra = { archived: true };
    await page.reload();
    const archCard = page.locator('#card-c-active-arch');
    await expect(archCard.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
    await expect(archCard.getByRole('button', { name: 'Set up private entry' })).toHaveCount(0);

    threadExtra = { archived: false, handed_off: { at: new Date().toISOString() } };
    await page.reload();
    await expect(archCard.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
    await expect(archCard.getByRole('button', { name: 'Set up private entry' })).toHaveCount(0);

    const cutoff = Date.now();
    threadExtra = { imported: { at: new Date(cutoff).toISOString() } };
    cards = [
      { ...makePrivateCard('c-historical', 'waiting'), at: new Date(cutoff - 1000).toISOString() },
      { ...makePrivateCard('c-current', 'waiting'), at: new Date(cutoff + 1000).toISOString() },
    ];
    await page.reload();
    await expect(page.locator('#card-c-current').getByRole('button', { name: 'Set up private entry' })).toBeVisible();
    await expect(page.locator('#card-c-historical')).toHaveCount(0);

    // Finite future deadline: open form closes at expiration
    await page.clock.install();
    const now = await page.evaluate(() => Date.now());
    threadExtra = {};
    cards = [makePrivateCard('c-expiring', 'waiting', { expires_at: now + 10_000 })];
    await page.reload();
    const expCard = page.locator('#card-c-expiring');
    await expCard.getByRole('button', { name: 'Set up private entry' }).click();
    await expect(expCard.locator('form')).toBeVisible();

    await page.clock.fastForward(12_000);
    await expect(expCard.locator('form')).toBeHidden();
    await expect(expCard.getByRole('button', { name: 'Set up private entry' })).toHaveCount(0);
    await expect(expCard.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);

    const nextDeadline = await page.evaluate(() => Date.now() + 30_000);
    cards = [makePrivateCard('c-deadline-redraw', 'waiting', { expires_at: nextDeadline })];
    await page.reload();
    const redrawAddressAction = page.locator('#card-c-deadline-redraw').getByRole('button', { name: 'Set up private entry' });
    await expect(redrawAddressAction).toBeVisible();
    // Move wall time past the deadline without firing the scheduled expiry callback.
    await page.clock.setSystemTime(nextDeadline + 1);
    await page.evaluate(() => document.dispatchEvent(new Event('selectionchange')));
    await expect(redrawAddressAction).toHaveCount(0);
  });

  test('12 [req 7] inline replacement warning has same controls, copy and dismiss behavior; warning without eligible request has none; no native links in either renderer', async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    await setupClipboardAndOpenSpy(page, testInfo);
    const t0 = Date.now();
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [
        {
          ...makePrivateCard('card-rep-active', 'waiting', {
            machine: 'workstation',
            code: 'R9Q2-4M8V',
            replaces_exposed_key: true,
          }),
          at: new Date(t0 - 1000).toISOString(),
        },
      ];
      body.items = [
        { type: 'human', id: 'h0', at: new Date(t0 - 4000).toISOString(), text: `Old key: ${REAL_GH}` },
        { type: 'human', id: 'h1', at: new Date(t0 - 2000).toISOString(), text: `New key: ${TEST_BEARER}` },
      ];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const warnings = page.locator('.warning-card');
    await expect(warnings).toHaveCount(2);

    // Warning without eligible request has no address/open actions
    const plainWarn = warnings.nth(0);
    await expect(plainWarn.getByRole('button', { name: 'Set up private entry' })).toHaveCount(0);
    await expect(plainWarn.getByRole('button', { name: 'Open private entry' })).toHaveCount(0);
    await expect(plainWarn.getByRole('button', { name: /Edit or remove sign-in address/ })).toHaveCount(0);
    await expect(plainWarn.locator('a[href]')).toHaveCount(0);

    // Warning with eligible request has full controls and no native links
    const repWarn = warnings.nth(1);
    await expect(repWarn.locator('a[href]')).toHaveCount(0);
    await repWarn.getByRole('button', { name: 'Set up private entry' }).click();
    await repWarn.getByLabel('Exact HTTPS address').fill('https://warn-entry.tail1234.ts.net:8444');
    await repWarn.getByRole('button', { name: 'Save address' }).click();

    await expect(repWarn).toContainText('https://warn-entry.tail1234.ts.net:8444');
    await expect(repWarn.getByRole('button', { name: 'Edit or remove sign-in address for workstation' })).toBeVisible();
    await expect(repWarn.locator('a[href]')).toHaveCount(0);

    await repWarn.getByRole('button', { name: 'Open private entry' }).click();
    const opened = await page.evaluate(() => window.__opened);
    expect(opened).toHaveLength(1);
    expect(opened[0].url).toMatch(/^https:\/\/warn-entry\.tail1234\.ts\.net:8444\/?$/);
    expect(opened[0].target).toBe('_blank');
    expect(String(opened[0].features || '')).toContain('noopener');
    expect(String(opened[0].features || '')).toContain('noreferrer');

    await repWarn.getByRole('button', { name: 'Copy request code' }).click();
    await expect(repWarn.getByRole('button', { name: 'Copied' })).toBeVisible();
    expect(await readCopiedText(page, testInfo)).toBe('R9Q2-4M8V');

    await repWarn.getByRole('button', { name: 'Dismiss' }).click();
    await expect(repWarn).toBeHidden();
    const standalone = page.locator('#card-card-rep-active');
    await expect(standalone).toBeVisible();
    await expect(standalone).toContainText('https://warn-entry.tail1234.ts.net:8444');
    await expect(standalone.locator('a[href]')).toHaveCount(0);
  });

  test('13 [req 8] two tabs refresh on save/remove, stale Save and Remove refuse to overwrite newer value, and obsolete still-rendered button never opens old target', async ({ page, context }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    await setupClipboardAndOpenSpy(page, testInfo);
    const page2 = await context.newPage();
    const fixedCard = makePrivateCard('card-req8', 'waiting', { machine: 'workstation' });
    const fixedItems = [{ type: 'assistant', id: 'a-sel', at: new Date().toISOString(), text: 'Selectable text outside card' }];
    const routeChat = async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [fixedCard];
      body.items = fixedItems;
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    };
    await page.route((url) => isChatPoll(url, made.id), routeChat);
    await page2.route((url) => isChatPoll(url, made.id), routeChat);

    try {
      await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
      await page2.goto(`${ctx.server.url}/app/thread?id=${made.id}`);

      const box1 = page.locator('#card-card-req8');
      const box2 = page2.locator('#card-card-req8');

      // Tab 1 saves -> Tab 2 refreshes
      await box1.getByRole('button', { name: 'Set up private entry' }).click();
      await box1.getByLabel('Exact HTTPS address').fill('https://tab1-v1.tail1234.ts.net:8444');
      await box1.getByRole('button', { name: 'Save address' }).click();
      await expect(box2).toContainText('https://tab1-v1.tail1234.ts.net:8444');
      await expect(box2.getByRole('button', { name: 'Open private entry' })).toBeVisible();

      // Tab 2 opens Edit against v1; Tab 1 updates to v2; Tab 2 stale Save refuses
      await box2.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
      await expect(box2.getByLabel('Exact HTTPS address')).toHaveValue('https://tab1-v1.tail1234.ts.net:8444');
      await box1.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
      await box1.getByLabel('Exact HTTPS address').fill('https://tab1-v2.tail1234.ts.net:8444');
      await box1.getByRole('button', { name: 'Save address' }).click();
      await expect(box1).toContainText('https://tab1-v2.tail1234.ts.net:8444');
      await page2.waitForFunction(() => String(localStorage.getItem('wc-private-entry:workstation') || '').includes('tab1-v2.tail1234.ts.net:8444'));
      await expect(box2.getByRole('button', { name: 'Save address' })).toBeVisible();

      await box2.getByLabel('Exact HTTPS address').fill('https://tab2-stale.tail1234.ts.net:8444');
      const saveBtn2 = box2.getByRole('button', { name: 'Save address' });
      await saveBtn2.focus();
      await saveBtn2.press('Enter');
      await expect(box2.locator('.card-error, [role="alert"], .setup-error').first()).toBeVisible();
      await expect(box1).toContainText('https://tab1-v2.tail1234.ts.net:8444');

      // Tab 2 opens Edit against v2; Tab 1 updates to v3; Tab 2 stale Remove refuses
      await box2.getByRole('button', { name: 'Cancel' }).click();
      await box2.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
      await expect(box2.getByLabel('Exact HTTPS address')).toHaveValue('https://tab1-v2.tail1234.ts.net:8444');
      await box1.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
      await box1.getByLabel('Exact HTTPS address').fill('https://tab1-v3.tail1234.ts.net:8444');
      await box1.getByRole('button', { name: 'Save address' }).click();
      await expect(box1).toContainText('https://tab1-v3.tail1234.ts.net:8444');
      await page2.waitForFunction(() => String(localStorage.getItem('wc-private-entry:workstation') || '').includes('tab1-v3.tail1234.ts.net:8444'));
      await expect(box2.getByRole('button', { name: 'Remove' })).toBeVisible();

      const removeBtn2 = box2.getByRole('button', { name: 'Remove' });
      await removeBtn2.focus();
      await removeBtn2.press('Enter');
      await expect(box2.locator('.card-error, [role="alert"], .setup-error').first()).toBeVisible();
      await expect(box1).toContainText('https://tab1-v3.tail1234.ts.net:8444');

      // Defer redraw on Tab 1 via selectingInChat, retain original DOM button handle, change address on Tab 2 to v4, dispatch click on retained node
      await box2.getByRole('button', { name: 'Cancel' }).click();
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('#card-card-req8 button'));
        window.__oldOpenBtn = btns.find((b) => b.textContent.trim() === 'Open private entry') || null;
        const bubble = document.querySelector('#chat .bubble.assistant');
        const range = document.createRange();
        range.selectNodeContents(bubble);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(range);
      });
      await box2.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
      await box2.getByLabel('Exact HTTPS address').fill('https://tab2-v4.tail1234.ts.net:8444');
      await box2.getByRole('button', { name: 'Save address' }).click();

      // Still-rendered retained DOM button on Tab 1 must never open obsolete v3
      const req8Res = await page.evaluate(() => {
        const btn = window.__oldOpenBtn;
        const connected = Boolean(btn && btn.isConnected);
        if (btn) btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        return { connected, opened: window.__opened };
      });
      expect(req8Res.connected).toBe(true);
      expect(req8Res.opened).toEqual([]);

      // Tab 2 removes -> Tab 1 refreshes after selection clears
      await page.evaluate(() => window.getSelection().removeAllRanges());
      await box2.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
      await box2.getByRole('button', { name: 'Remove' }).click();
      await expect(box1.getByRole('button', { name: 'Set up private entry' })).toBeVisible();
    } finally {
      await page2.close();
    }
  });

  test('14 [req 9] both renderers with deferred redraw and unchanged storage block old Open button once latest request becomes ineligible', async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    await setupClipboardAndOpenSpy(page, testInfo);
    const t0 = Date.now();
    let eligible = true;
    let pollTitle = 'Initial thread title';

    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.thread = { ...body.thread, title: pollTitle };
      body.items = [
        { type: 'human', id: 'h1', at: new Date(t0 - 2000).toISOString(), text: `Leaked key: ${TEST_BEARER}` },
        { type: 'assistant', id: 'a1', at: new Date(t0 - 1500).toISOString(), text: 'Selectable assistant text outside any card' },
      ];
      body.cards = [
        {
          ...makePrivateCard('card-standalone', 'waiting', {
            machine: 'workstation',
            code: 'STND-1111',
            state: eligible ? 'waiting' : 'cancelled',
          }),
          at: new Date(t0 - 1200).toISOString(),
        },
        {
          ...makePrivateCard('card-rep-warn', 'waiting', {
            machine: 'workstation',
            code: 'WARN-2222',
            replaces_exposed_key: true,
            state: eligible ? 'waiting' : 'cancelled',
          }),
          at: new Date(t0 - 1000).toISOString(),
        },
      ];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    const standalone = page.locator('#card-card-standalone');
    const repWarn = page.locator('.warning-card');

    // Save address once for workstation
    await standalone.getByRole('button', { name: 'Set up private entry' }).click();
    await standalone.getByLabel('Exact HTTPS address').fill('https://workstation.tail1234.ts.net:8444');
    await standalone.getByRole('button', { name: 'Save address' }).click();

    await expect(standalone.getByRole('button', { name: 'Open private entry' })).toBeVisible();
    await expect(repWarn.getByRole('button', { name: 'Open private entry' })).toBeVisible();

    // Retain original DOM button handles and snapshot localStorage before deferring redraw
    const storageBefore = await page.evaluate(() => {
      const sBtns = Array.from(document.querySelectorAll('#card-card-standalone button'));
      const wBtns = Array.from(document.querySelectorAll('.warning-card button'));
      window.__oldStandaloneBtn = sBtns.find((b) => b.textContent.trim() === 'Open private entry') || null;
      window.__oldWarnBtn = wBtns.find((b) => b.textContent.trim() === 'Open private entry') || null;
      const snap = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        snap[k] = localStorage.getItem(k);
      }
      return snap;
    });

    // Select text in #chat outside .card so renderChat is deferred
    await page.evaluate(() => {
      const bubble = document.querySelector('#chat .bubble.assistant');
      const range = document.createRange();
      range.selectNodeContents(bubble);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
    });

    // Make latest request ineligible and update thread title (rendered by renderHead outside renderChat)
    eligible = false;
    pollTitle = 'Ineligible after poll';
    await page.waitForResponse((res) => isChatPoll(res.url(), made.id), { timeout: 6000 });
    await expect(page.locator('#head h1')).toHaveText('Ineligible after poll');

    // Both old Open buttons are still connected/same DOM nodes; dispatch click directly on those nodes
    const req9Res = await page.evaluate(() => {
      const sBtn = window.__oldStandaloneBtn;
      const wBtn = window.__oldWarnBtn;
      const sConnected = Boolean(sBtn && sBtn.isConnected);
      const wConnected = Boolean(wBtn && wBtn.isConnected);
      if (sBtn) sBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      if (wBtn) wBtn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      const snapAfter = {};
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        snapAfter[k] = localStorage.getItem(k);
      }
      return { sConnected, wConnected, opened: window.__opened, snapAfter };
    });
    expect(req9Res.sConnected).toBe(true);
    expect(req9Res.wConnected).toBe(true);
    expect(req9Res.opened).toEqual([]);
    expect(req9Res.snapAfter).toEqual(storageBefore);
  });

  test('15 [req 10] capture waiting saved, no-address, setup/edit mobile (390x844) and waiting saved desktop (1280x900) screenshots', async ({ page }, testInfo) => {
    const made = await ctx.make({ cli: 'claude' });
    await page.route('**/api/settings/theme', (route) => route.fulfill({
      json: { mode: 'light', preset: 'default', accent: null, custom: [], revision: 1 },
    }));
    await page.route((url) => isChatPoll(url, made.id), async (route) => {
      const { response: res, json: body } = await fetchUnconditionalChat(route);
      body.cards = [makePrivateCard('card-shot', 'waiting', { machine: 'workstation', code: '7K4M-9P2X' })];
      await route.fulfill({ status: res.status(), contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    await expect(page.locator('html')).toHaveAttribute('data-theme-mode', 'light');
    const box = page.locator('#card-card-shot');
    await expect(box.getByRole('button', { name: 'Set up private entry' })).toBeVisible();

    const noAddrPath = path.join(SCREENSHOT_DIR, `private-entry-no-address-mobile-${testInfo.project.name}.png`);
    await page.screenshot({ path: noAddrPath });
    expect(fs.existsSync(noAddrPath)).toBe(true);

    await box.getByRole('button', { name: 'Set up private entry' }).click();
    await box.getByLabel('Exact HTTPS address').fill('https://workstation.tail1234.ts.net:8444');
    await box.getByRole('button', { name: 'Save address' }).click();
    await box.getByRole('button', { name: 'Edit or remove sign-in address for workstation' }).click();
    await expect(box.getByRole('button', { name: 'Remove' })).toBeVisible();
    const setupEditPath = path.join(SCREENSHOT_DIR, `private-entry-setup-edit-mobile-${testInfo.project.name}.png`);
    await page.screenshot({ path: setupEditPath });
    expect(fs.existsSync(setupEditPath)).toBe(true);

    await box.getByRole('button', { name: 'Cancel' }).click();
    await expect(box.getByRole('button', { name: 'Open private entry' })).toBeVisible();
    const savedMobilePath = path.join(SCREENSHOT_DIR, `private-entry-waiting-saved-mobile-${testInfo.project.name}.png`);
    await page.screenshot({ path: savedMobilePath });
    expect(fs.existsSync(savedMobilePath)).toBe(true);

    await page.setViewportSize({ width: 1280, height: 900 });
    await expect(box.getByRole('button', { name: 'Open private entry' })).toBeVisible();
    const savedDesktopPath = path.join(SCREENSHOT_DIR, `private-entry-waiting-saved-desktop-${testInfo.project.name}.png`);
    await page.screenshot({ path: savedDesktopPath });
    expect(fs.existsSync(savedDesktopPath)).toBe(true);
    console.log('SHOTS:', JSON.stringify({ noAddrPath, setupEditPath, savedMobilePath, savedDesktopPath }));
  });
});
