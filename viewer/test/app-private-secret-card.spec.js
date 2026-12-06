'use strict';

const fs = require('fs');
const path = require('path');
const { test, expect } = require('@playwright/test');
const { thread } = require('./helpers/app.js');
const { startWorld, signIn } = require('./helpers/app-threads-world');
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

  test('2 mobile thread renders blocked, expired, waiting request cards and handles copy/decline/talk without broker URLs', async ({ page }, testInfo) => {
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
      makePrivateCard('card-waiting', 'waiting'),
    ];
    await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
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
    // adjacent cards must have 10px gaps, waiting card geometry aligns with v3 (~374px within 2px, no fixed height),
    // directions wrap to 3 lines, and "Talk about it" starts a second row with its narrow intrinsic width.
    const fit = await page.evaluate(() => {
      const headRect = document.querySelector('#head').getBoundingClientRect();
      const compRect = document.querySelector('#composer').getBoundingClientRect();
      const blockedCard = document.querySelector('#card-card-blocked').getBoundingClientRect();
      const expiredCard = document.querySelector('#card-card-expired').getBoundingClientRect();
      const waitingCard = document.querySelector('#card-card-waiting').getBoundingClientRect();
      const blockedEyebrow = document.querySelector('#card-card-blocked .eyebrow').getBoundingClientRect();
      const blockedBadge = document.querySelector('#card-card-blocked .badge').getBoundingClientRect();
      const expiredEyebrow = document.querySelector('#card-card-expired .eyebrow').getBoundingClientRect();
      const dirEl = document.querySelector('#card-card-waiting .directions');
      const dirRect = dirEl.getBoundingClientRect();
      const dirLineHeight = parseFloat(getComputedStyle(dirEl).lineHeight);
      const actionBtns = Array.from(document.querySelectorAll('#card-card-waiting .actions button'));
      const copyRect = actionBtns[0].getBoundingClientRect();
      const declineRect = actionBtns[1].getBoundingClientRect();
      const talkRect = actionBtns[2].getBoundingClientRect();
      return {
        headBottom: headRect.bottom,
        compTop: compRect.top,
        gapBlockedExpired: Math.round((expiredCard.top - blockedCard.bottom) * 10) / 10,
        gapExpiredWaiting: Math.round((waitingCard.top - expiredCard.bottom) * 10) / 10,
        waitingHeight: Math.round(waitingCard.height * 10) / 10,
        dirLines: Math.round(dirRect.height / dirLineHeight),
        blockedTop: blockedEyebrow.top,
        badgeTop: blockedBadge.top,
        expiredTop: expiredEyebrow.top,
        copyTop: copyRect.top,
        copyBottom: copyRect.bottom,
        copyWidth: Math.round(copyRect.width * 10) / 10,
        declineTop: declineRect.top,
        declineBottom: declineRect.bottom,
        talkTop: talkRect.top,
        talkBottom: talkRect.bottom,
        talkWidth: Math.round(talkRect.width * 10) / 10,
      };
    });
    expect(Math.abs(fit.gapBlockedExpired - 10)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.gapExpiredWaiting - 10)).toBeLessThanOrEqual(1);
    expect(Math.abs(fit.waitingHeight - 374)).toBeLessThanOrEqual(2);
    expect(fit.dirLines).toBe(3);
    expect(fit.blockedTop).toBeGreaterThanOrEqual(fit.headBottom - 1);
    expect(fit.badgeTop).toBeGreaterThanOrEqual(fit.headBottom - 1);
    expect(fit.expiredTop).toBeGreaterThanOrEqual(fit.headBottom - 1);
    expect(Math.abs(fit.copyTop - fit.declineTop)).toBeLessThanOrEqual(4);
    expect(fit.talkTop).toBeGreaterThanOrEqual(fit.copyBottom - 1);
    expect(fit.talkTop).toBeGreaterThanOrEqual(fit.declineBottom - 1);
    expect(fit.talkWidth).toBeLessThan(fit.copyWidth - 20);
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

  test('3 supplied status card, existing post-exposure warning, and pre-send composer prevention are distinct', async ({ page }, testInfo) => {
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
        }),
        at: tRep,
      },
    ];
    await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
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
    await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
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
    await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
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
    await page.route(`**/api/threads/${made.id}/chat`, async (route) => {
      const res = await route.fetch();
      const body = await res.json();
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
});
