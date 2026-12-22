'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { makeTempSync } = require('../../test-support/run-dir');

const WEB_DIR = path.resolve(__dirname, '../../secret-helper/web');

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function publicTool(t) {
  const grant = t.active_grant && t.active_grant.grant_id ? t.active_grant : null;
  return {
    tool_id: t.tool_id,
    revision: t.revision,
    label: t.label,
    origin: t.origin,
    credential: t.credential,
    enabled: t.enabled,
    available: Boolean(t.enabled && grant),
    grant_expires_at: grant ? grant.expires_at : null,
    operations: t.operations,
    active_grant: grant ? { grant_id: grant.grant_id, expires_at: grant.expires_at } : null,
  };
}

function startContractFake() {
  const state = {
    validCredential: 'owner-secret-passphrase-123',
    token: 'tok-mem-001',
    machine: 'workstation',
    attemptCounter: 0,
    dropNextSubmit: false,
    staleNextRemove: false,
    receivedCookies: [],
    apiCalls: [],
    proposals: [
      {
        proposal_id: '00000000-0000-4000-8000-000000000101',
        tool_id: '00000000-0000-4000-8000-000000000202',
        base_revision: null,
        label: 'custom-webhook',
        origin: 'https://api.unknown-vendor.example',
        credential: { type: 'header', name: 'X-Webhook-Key' },
        operations: [
          {
            id: 'send_hook',
            method: 'POST',
            path: '/hooks',
            arguments: { path: {}, query: {}, body: { event: { type: 'string', required: true } } },
            response: [['id'], ['delivered']],
          },
        ],
        created_at: Date.now() - 120000,
      },
    ],
    tools: [
      {
        tool_id: '00000000-0000-4000-8000-000000000201',
        revision: '00000000-0000-4000-8000-000000000301',
        label: 'invoice-sync',
        origin: 'https://api.stripe.com',
        credential: { type: 'header', name: 'STRIPE_API_KEY' },
        enabled: true,
        operations: [
          {
            id: 'list_invoices',
            method: 'GET',
            path: '/v1/invoices',
            arguments: { path: {}, query: { limit: { type: 'integer', required: false } }, body: {} },
            response: [['data', null, 'id']],
          },
          {
            id: 'finalize_invoice',
            method: 'POST',
            path: '/v1/invoices/{id}/finalize',
            arguments: { path: { id: { type: 'string', required: true } }, query: {}, body: {} },
            response: [['id'], ['status']],
          },
        ],
        active_grant: {
          grant_id: '00000000-0000-4000-8000-000000000401',
          expires_at: Date.now() + 7 * 3600 * 1000,
        },
      },
      {
        tool_id: '00000000-0000-4000-8000-000000000203',
        revision: '00000000-0000-4000-8000-000000000303',
        label: 'single-op-read',
        origin: 'https://api.example.org:8443',
        credential: { type: 'bearer' },
        enabled: true,
        operations: [
          {
            id: 'get_status',
            method: 'GET',
            path: '/v1/status',
            arguments: {},
            response: [['ok']],
          },
        ],
        active_grant: null,
      },
    ],
    requests: {
      '7K4M-9P2X': {
        admission_id: '00000000-0000-4000-8000-000000000501',
        why: 'Sync billing invoices · Atlas',
        operation_id: 'finalize_invoice',
        deadline: Date.now() + 54 * 60 * 1000,
        created_at: Date.now() - 6 * 60 * 1000,
        state: 'pending',
        tool_id: '00000000-0000-4000-8000-000000000201',
      },
      'SINGLE-1': {
        admission_id: '00000000-0000-4000-8000-000000000504',
        why: 'Check single endpoint status',
        operation_id: 'get_status',
        deadline: Date.now() + 52 * 60 * 1000,
        created_at: Date.now() - 8 * 60 * 1000,
        state: 'pending',
        tool_id: '00000000-0000-4000-8000-000000000203',
      },
      'STALE-OP-1': {
        admission_id: '00000000-0000-4000-8000-000000000502',
        why: 'Run removed operation',
        operation_id: 'deleted_op',
        deadline: Date.now() + 50 * 60 * 1000,
        created_at: Date.now() - 10 * 60 * 1000,
        state: 'pending',
        tool_id: '00000000-0000-4000-8000-000000000201',
      },
      'XSS-META-1': {
        admission_id: '00000000-0000-4000-8000-000000000503',
        why: '<img src=x onerror="window.__xss=true"> Invoice check',
        operation_id: 'list_invoices',
        deadline: Date.now() + 50 * 60 * 1000,
        created_at: Date.now() - 10 * 60 * 1000,
        state: 'pending',
        tool_id: '00000000-0000-4000-8000-000000000201',
      },
    },
    attempts: new Map(),
    receipts: [
      {
        attempt_id: '00000000-0000-4000-8000-000000000601',
        admission_id: '00000000-0000-4000-8000-000000000500',
        tool_id: '00000000-0000-4000-8000-000000000201',
        revision: '00000000-0000-4000-8000-000000000301',
        tool_label: 'invoice-sync',
        why: 'Earlier invoice run',
        status: 'supplied',
        submitted_at: Date.now() - 10 * 3600 * 1000,
        grant_active: false,
      },
    ],
  };

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (req.method === 'GET') {
      const fileMap = {
        '/': { file: 'index.html', type: 'text/html; charset=utf-8' },
        '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8' },
        '/entry.css': { file: 'entry.css', type: 'text/css; charset=utf-8' },
        '/entry.js': { file: 'entry.js', type: 'application/javascript; charset=utf-8' },
      };
      const entry = fileMap[urlPath];
      if (!entry) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      const content = fs.readFileSync(path.join(WEB_DIR, entry.file));
      res.writeHead(200, { 'Content-Type': entry.type, 'Cache-Control': 'no-store' });
      res.end(content);
      return;
    }

    if (req.method !== 'POST' || !urlPath.startsWith('/api/')) {
      sendJson(res, 404, { ok: false, error: 'not found' });
      return;
    }

    if (req.headers.cookie) {
      state.receivedCookies.push(req.headers.cookie);
    }

    const endpoint = urlPath.slice('/api/'.length);
    const body = await readJsonBody(req);
    state.apiCalls.push({
      endpoint,
      origin: req.headers.origin || null,
      hasAuth: Boolean(req.headers.authorization),
      bodyKeys: Object.keys(body || {}),
    });

    if (endpoint === 'login') {
      if (body.credential !== state.validCredential) {
        sendJson(res, 401, { ok: false, error: 'invalid credential' });
        return;
      }
      sendJson(res, 200, { ok: true, token: state.token });
      return;
    }

    if (req.headers.authorization !== `Bearer ${state.token}`) {
      sendJson(res, 401, { ok: false, error: 'invalid or expired session' });
      return;
    }

    if (endpoint === 'overview') {
      if (state.dropNextOverview) {
        state.dropNextOverview = false;
        req.socket.destroy();
        return;
      }
      sendJson(res, 200, {
        ok: true,
        machine: state.machine,
        proposals: state.proposals,
        tools: state.tools.map(publicTool),
        receipts: state.receipts,
      });
      return;
    }

    if (endpoint === 'review') {
      const codeNorm = String(body.code || '').trim().toUpperCase();
      const r = state.requests[codeNorm];
      if (!r) {
        sendJson(res, 404, { ok: false, error: 'request code is invalid or no longer active' });
        return;
      }
      if (r.state !== 'pending') {
        sendJson(res, 409, { ok: false, error: `request is ${r.state}` });
        return;
      }
      const tool = state.tools.find((t) => t.tool_id === r.tool_id);
      if (!tool || !tool.enabled) {
        sendJson(res, 409, { ok: false, error: 'tool revision is no longer active' });
        return;
      }
      state.attemptCounter += 1;
      const attemptId = `00000000-0000-4000-8000-0000000007${String(state.attemptCounter).padStart(2, '0')}`;
      state.attempts.set(attemptId, {
        attempt_id: attemptId,
        code: codeNorm,
        admission_id: r.admission_id,
        tool_id: tool.tool_id,
        revision: tool.revision,
        grant_id: tool.active_grant ? tool.active_grant.grant_id : null,
      });
      // Exact broker review shape: request has no code or state; uses deadline.
      sendJson(res, 200, {
        ok: true,
        machine: state.machine,
        request: {
          admission_id: r.admission_id,
          why: r.why,
          operation_id: r.operation_id,
          deadline: r.deadline,
          created_at: r.created_at,
        },
        tool: {
          tool_id: tool.tool_id,
          revision: tool.revision,
          label: tool.label,
          origin: tool.origin,
          credential: tool.credential,
          operations: tool.operations,
        },
        attempt_id: attemptId,
        grant_id: tool.active_grant ? tool.active_grant.grant_id : null,
      });
      return;
    }

    if (endpoint === 'submit') {
      const att = state.attempts.get(body.attempt_id);
      if (!att) {
        sendJson(res, 404, { ok: false, error: 'unknown submission attempt' });
        return;
      }
      if (typeof body.key !== 'string' || Buffer.byteLength(body.key, 'utf8') > 8192) {
        sendJson(res, 400, { ok: false, error: 'key exceeds maximum allowed length' });
        return;
      }
      const reqRec = state.requests[att.code];
      if (!reqRec || reqRec.state !== 'pending') {
        sendJson(res, 409, { ok: false, error: `request already ${reqRec ? reqRec.state : 'closed'}` });
        return;
      }
      const tool = state.tools.find((t) => t.tool_id === att.tool_id);
      reqRec.state = 'supplied';
      const newGrantId = `00000000-0000-4000-8000-0000000008${String(state.attemptCounter).padStart(2, '0')}`;
      const expiresAt = Date.now() + 8 * 3600 * 1000;
      tool.active_grant = { grant_id: newGrantId, expires_at: expiresAt };
      const receipt = {
        attempt_id: att.attempt_id,
        admission_id: att.admission_id,
        tool_id: tool.tool_id,
        revision: tool.revision,
        tool_label: tool.label,
        why: reqRec.why,
        status: 'supplied',
        submitted_at: Date.now(),
        grant_active: true,
        grant_expires_at: expiresAt,
      };
      for (const prev of state.receipts) {
        if (prev.tool_id === tool.tool_id) {
          prev.grant_active = false;
          delete prev.grant_expires_at;
        }
      }
      state.receipts.unshift(receipt);
      att.receipt = receipt;

      if (state.dropNextSubmit) {
        state.dropNextSubmit = false;
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.flushHeaders();
        res.write('{"ok":', () => req.socket.destroy());
        return;
      }
      sendJson(res, 200, { ok: true, receipt });
      return;
    }

    if (endpoint === 'receipt') {
      const att = state.attempts.get(body.attempt_id);
      if (!att || !att.receipt) {
        sendJson(res, 404, { ok: false, error: 'receipt not found or expired' });
        return;
      }
      sendJson(res, 200, { ok: true, receipt: att.receipt });
      return;
    }

    if (endpoint === 'approve') {
      const idx = state.proposals.findIndex((p) => p.proposal_id === body.proposal_id);
      if (idx === -1) {
        sendJson(res, 404, { ok: false, error: 'proposal not found' });
        return;
      }
      const [prop] = state.proposals.splice(idx, 1);
      const approved = {
        tool_id: prop.tool_id,
        revision: '00000000-0000-4000-8000-000000000901',
        label: prop.label,
        origin: prop.origin,
        credential: prop.credential,
        enabled: true,
        operations: prop.operations,
        active_grant: null,
      };
      state.tools.push(approved);
      sendJson(res, 200, { ok: true, tool: publicTool(approved) });
      return;
    }

    if (endpoint === 'reject') {
      const idx = state.proposals.findIndex((p) => p.proposal_id === body.proposal_id);
      if (idx === -1) {
        sendJson(res, 404, { ok: false, error: 'proposal not found' });
        return;
      }
      state.proposals.splice(idx, 1);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (endpoint === 'remove') {
      if (state.staleNextRemove) {
        state.staleNextRemove = false;
        sendJson(res, 409, { ok: false, error: 'stale grant; refresh key list' });
        return;
      }
      const tool = state.tools.find((t) => t.tool_id === body.tool_id);
      if (!tool || !tool.active_grant || tool.active_grant.grant_id !== body.grant_id) {
        sendJson(res, 409, { ok: false, error: 'stale grant; refresh key list' });
        return;
      }
      tool.active_grant = null;
      for (const rec of state.receipts) {
        if (rec.tool_id === tool.tool_id) {
          rec.grant_active = false;
          delete rec.grant_expires_at;
        }
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    if (endpoint === 'disable') {
      const tool = state.tools.find((t) => t.tool_id === body.tool_id);
      if (!tool || !tool.enabled || tool.revision !== body.revision) {
        sendJson(res, 409, { ok: false, error: 'stale tool revision; refresh and try again' });
        return;
      }
      tool.enabled = false;
      tool.revision = '00000000-0000-4000-8000-000000000999';
      tool.active_grant = null;
      sendJson(res, 200, { ok: true, tool: publicTool(tool) });
      return;
    }

    sendJson(res, 404, { ok: false, error: 'not found' });
  });

  return {
    state,
    start: () => new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        resolve({ url: `http://127.0.0.1:${addr.port}`, port: addr.port });
      });
    }),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function startSiblingHubServer() {
  const hits = [];
  const server = http.createServer((req, res) => {
    hits.push({ method: req.method, url: req.url });
    if (req.url === '/hub') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'wc_remember=sibling-hub-secret; Path=/; HttpOnly',
      });
      res.end('<html><body>Hub</body></html>');
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  return {
    hits,
    start: () => new Promise((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        resolve({ url: `http://127.0.0.1:${addr.port}`, port: addr.port });
      });
    }),
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test.describe('private secret owner UI', () => {
  test('enforces sign-in gate, in-memory token, sibling-port isolation, and reload sign-out', async ({ page }) => {
    const broker = startContractFake();
    const sibling = startSiblingHubServer();
    const { url: brokerUrl } = await broker.start();
    const { url: siblingUrl } = await sibling.start();

    try {
      await page.goto(`${siblingUrl}/hub`);
      await page.goto(brokerUrl);

      await expect(page.locator('#signin-section')).toBeVisible();
      await expect(page.locator('#workspace')).toBeHidden();
      await expect(page.locator('#secret-form')).toBeHidden();

      await page.fill('#owner-credential', 'wrong-pass');
      await page.click('#signin-submit');
      await expect(page.locator('#signin-error')).toContainText('invalid credential');
      await expect(page.locator('#workspace')).toBeHidden();

      await page.fill('#owner-credential', broker.state.validCredential);
      await page.click('#signin-submit');
      await expect(page.locator('#workspace')).toBeVisible();
      await expect(page.locator('#signin-pill')).toHaveText('Owner signed in');

      const storageCheck = await page.evaluate(() => ({
        localLen: window.localStorage.length,
        sessionLen: window.sessionStorage.length,
        cookie: document.cookie,
      }));
      expect(storageCheck).toEqual({ localLen: 0, sessionLen: 0, cookie: '' });

      expect(broker.state.receivedCookies).toEqual([]);
      expect(sibling.hits.filter((h) => h.url.startsWith('/api/'))).toEqual([]);
      for (const call of broker.state.apiCalls) {
        expect(call.origin).toBe(brokerUrl);
      }

      await page.reload();
      await expect(page.locator('#signin-section')).toBeVisible();
      await expect(page.locator('#workspace')).toBeHidden();
    } finally {
      await broker.close();
      await sibling.close();
    }
  });

  test('displays exact host:port, full operation scope, broker key limits, DOM text safety, and retry-only-via-status', async ({ page }) => {
    const broker = startContractFake();
    const { url: brokerUrl } = await broker.start();

    try {
      await page.goto(brokerUrl);
      await page.fill('#owner-credential', broker.state.validCredential);
      await page.click('#signin-submit');
      await expect(page.locator('#workspace')).toBeVisible();

      // Stale operation ID in request hides paste form and shows stale error.
      await page.fill('#code-input', 'STALE-OP-1');
      await page.click('#code-load-btn');
      await expect(page.locator('#review-error')).toContainText('not in the approved tool revision');
      await expect(page.locator('#secret-form')).toBeHidden();

      // XSS-like metadata renders as DOM text only.
      await page.click('#code-change-btn');
      await page.fill('#code-input', 'XSS-META-1');
      await page.click('#code-load-btn');
      await expect(page.locator('#page-context')).toContainText('<img src=x onerror=');
      expect(await page.evaluate(() => Boolean(window.__xss))).toBe(false);

      // Single operation renders compactly with explicit non-443 host:port.
      await page.click('#code-change-btn');
      await page.fill('#code-input', 'SINGLE-1');
      await page.click('#code-load-btn');
      await expect(page.locator('#dest-origin')).toHaveText('api.example.org:8443');
      await expect(page.locator('#dest-ops-list .op-item.is-compact')).toHaveCount(1);

      // Multi-operation scope with explicit :443 port, write highlighting, and operation details.
      await page.click('#code-change-btn');
      await page.fill('#code-input', '7K4M-9P2X');
      await page.click('#code-load-btn');
      await expect(page.locator('#dest-origin')).toHaveText('api.stripe.com:443');
      await expect(page.locator('#request-expiry')).toContainText('1h limit');
      await expect(page.locator('#dest-ops-label')).toHaveText('Allowed operations (2)');
      await expect(page.locator('#dest-ops-list .op-item.is-write')).toContainText('POST');
      await expect(page.locator('#dest-ops-list .op-item.is-requested')).toContainText('Requested operation');
      await page.locator('#dest-ops-list .op-details summary').first().click();
      await expect(page.locator('#dest-ops-list .op-schema').first()).toContainText('list_invoices');

      // Header-safe validation rejects control chars and >8192 bytes without sending.
      const beforeSubmitCount = broker.state.apiCalls.filter((c) => c.endpoint === 'submit').length;
      await page.fill('#secret-input', 'sk-bad\tvalue');
      await page.click('#secret-submit-btn');
      await expect(page.locator('#secret-error')).toContainText('control characters');

      await page.fill('#secret-input', 'a'.repeat(8193));
      await page.click('#secret-submit-btn');
      await expect(page.locator('#secret-error')).toContainText('maximum allowed size');
      expect(broker.state.apiCalls.filter((c) => c.endpoint === 'submit').length).toBe(beforeSubmitCount);

      // Simulate lost submit response -> retry only via status lookup (no key resent).
      broker.state.dropNextSubmit = true;
      await page.fill('#secret-input', 'sk-live-dummy-9999');
      await page.click('#secret-submit-btn');

      await expect(page.locator('#secret-input')).toHaveValue('');
      await expect(page.locator('#receipt-card')).toBeVisible();
      await expect(page.locator('#receipt-status-pill')).toHaveText('Status unconfirmed');
      await expect(page.locator('#check-receipt-btn')).toBeVisible();

      await page.click('#check-receipt-btn');
      await expect(page.locator('#receipt-status-pill')).toHaveText('supplied');
      await expect(page.locator('#receipt-meta')).toContainText('Sync billing invoices');
      const receiptCalls = broker.state.apiCalls.filter((c) => c.endpoint === 'receipt');
      expect(receiptCalls.length).toBe(1);
      expect(receiptCalls[0].bodyKeys).toEqual(['attempt_id']);
    } finally {
      await broker.close();
    }
  });

  test('enforces distinct two-tab attempts, approvals, exact active_grant Remove and enabled Disable, and historical vs current grants', { tag: '@firefox' }, async ({ browser }) => {
    const broker = startContractFake();
    const { url: brokerUrl } = await broker.start();

    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const tab1 = await ctx1.newPage();
    const tab2 = await ctx2.newPage();

    try {
      for (const tab of [tab1, tab2]) {
        await tab.goto(brokerUrl);
        await tab.fill('#owner-credential', broker.state.validCredential);
        await tab.click('#signin-submit');
        await expect(tab.locator('#workspace')).toBeVisible();
        await tab.fill('#code-input', '7K4M-9P2X');
        await tab.click('#code-load-btn');
        await expect(tab.locator('#secret-form')).toBeVisible();
      }

      expect(broker.state.attemptCounter).toBe(2);

      broker.state.dropNextOverview = true;
      await tab1.fill('#secret-input', 'sk-tab1-dummy-key');
      await tab1.click('#secret-submit-btn');
      await expect(tab1.locator('#receipt-status-pill')).toHaveText('supplied');
      await expect.poll(() => broker.state.dropNextOverview).toBe(false);
      await expect(tab1.locator('#receipt-status-pill')).toHaveText('supplied');

      await tab2.fill('#secret-input', 'sk-tab2-dummy-key');
      await tab2.click('#secret-submit-btn');
      await expect(tab2.locator('#review-error')).toContainText('already supplied');
      await expect(tab2.locator('#secret-form')).toBeHidden();

      await expect(tab1.locator('#receipts-list')).toContainText('Active grant');
      await expect(tab1.locator('#receipts-list')).toContainText('Historical only');

      // Remove appears only for active_grant tools (1 of 2 initially), Disable for enabled tools (2 of 2).
      await expect(tab1.locator('#tools-list').getByRole('button', { name: 'Remove key' })).toHaveCount(1);
      await expect(tab1.locator('#tools-list').getByRole('button', { name: 'Disable' })).toHaveCount(2);

      // Approve pending proposal.
      await expect(tab1.locator('#proposals-panel')).toBeVisible();
      await tab1.locator('#proposals-panel').getByRole('button', { name: 'Approve destination' }).click();
      await expect(tab1.locator('#proposals-panel')).toContainText('No pending tool proposals');
      await expect(tab1.locator('#proposals-panel').getByRole('button', { name: 'Approve destination' })).toHaveCount(0);
      await expect(tab1.locator('#tools-list')).toContainText('custom-webhook');
      await expect(tab1.locator('#tools-list').getByRole('button', { name: 'Disable' })).toHaveCount(3);

      // Stale remove shows error and refreshes overview; second remove succeeds.
      broker.state.staleNextRemove = true;
      await tab1.locator('#tools-list').getByRole('button', { name: 'Remove key' }).first().click();
      await expect(tab1.locator('#global-banner')).toContainText('stale grant');

      await tab1.locator('#tools-list').getByRole('button', { name: 'Remove key' }).first().click();
      await expect(tab1.locator('#global-banner')).toContainText('Active key removed');
      await expect(tab1.locator('#tools-list').getByRole('button', { name: 'Remove key' })).toHaveCount(0);

      // Disable removes Disable button for that tool.
      await tab1.locator('#tools-list').getByRole('button', { name: 'Disable' }).first().click();
      await expect(tab1.locator('#global-banner')).toContainText('Tool revision disabled');
      await expect(tab1.locator('#tools-list').getByRole('button', { name: 'Disable' })).toHaveCount(2);

      // Overview sign-out button returns to signed-out gate.
      await tab1.click('#overview-signout-btn');
      await expect(tab1.locator('#signin-section')).toBeVisible();
      await expect(tab1.locator('#workspace')).toBeHidden();
    } finally {
      await ctx1.close();
      await ctx2.close();
      await broker.close();
    }
  });

  async function assertOwnerHeadersContained(page, broker, label) {
    const metrics = await page.evaluate(() => {
      const panels = ['#signin-status-panel', '#proposals-panel', '#tools-panel'].map((sel) => document.querySelector(sel));
      return panels.map((panel, idx) => {
        const rect = panel.getBoundingClientRect();
        const style = getComputedStyle(panel);
        const contentLeft = rect.left + parseFloat(style.borderLeftWidth) + parseFloat(style.paddingLeft);
        const contentRight = rect.right - parseFloat(style.borderRightWidth) - parseFloat(style.paddingRight);
        const head = panel.querySelector('.alt-head');
        const heading = head.querySelector('h3');
        const secondary = head.lastElementChild;
        const hBox = heading.getBoundingClientRect();
        const sBox = secondary.getBoundingClientRect();
        const nextRect = panels[idx + 1] ? panels[idx + 1].getBoundingClientRect() : null;
        const sampleRight = document.elementFromPoint(
          Math.min(Math.max(sBox.left + 1, sBox.right - 2), window.innerWidth - 1),
          sBox.top + sBox.height / 2,
        );
        const sampleCenter = document.elementFromPoint(
          Math.min(sBox.left + sBox.width / 2, window.innerWidth - 1),
          sBox.top + sBox.height / 2,
        );
        const sameRow = Math.min(hBox.bottom, sBox.bottom) > Math.max(hBox.top, sBox.top) + 1;
        const childrenOverlap = sameRow
          ? hBox.right > sBox.left + 1
          : false;
        return {
          id: panel.id,
          panelTop: rect.top,
          panelLeft: rect.left,
          panelRight: rect.right,
          contentLeft,
          contentRight,
          nextPanelLeft: nextRect ? nextRect.left : null,
          headingText: heading.textContent.trim(),
          secondaryText: secondary.textContent.trim(),
          headingInContent: hBox.width > 0 && hBox.height > 0 && hBox.left >= contentLeft - 1 && hBox.right <= contentRight + 1,
          secondaryInContent: sBox.width > 0 && sBox.height > 0 && sBox.left >= contentLeft - 1 && sBox.right <= contentRight + 1,
          withinViewport: hBox.right <= window.innerWidth + 1 && sBox.right <= window.innerWidth + 1,
          noNeighborOverlap: !nextRect || (hBox.right <= nextRect.left + 1 && sBox.right <= nextRect.left + 1),
          childrenOverlap,
          secondaryVisibleAtPoint: Boolean(
            sampleRight && secondary.contains(sampleRight) && sampleCenter && secondary.contains(sampleCenter),
          ),
        };
      });
    });

    expect(metrics.length, `${label}: 3 panels`).toBe(3);
    expect(Math.abs(metrics[0].panelTop - metrics[1].panelTop), `${label}: row 0-1`).toBeLessThan(5);
    expect(Math.abs(metrics[1].panelTop - metrics[2].panelTop), `${label}: row 1-2`).toBeLessThan(5);
    expect(metrics[0].panelLeft < metrics[1].panelLeft && metrics[1].panelLeft < metrics[2].panelLeft, `${label}: ordered`).toBe(true);

    for (const m of metrics) {
      expect(m.headingInContent, `${label} ${m.id}: heading (${m.headingText}) in content bounds`).toBe(true);
      expect(m.secondaryInContent, `${label} ${m.id}: secondary (${m.secondaryText}) in content bounds`).toBe(true);
      expect(m.withinViewport, `${label} ${m.id}: within viewport`).toBe(true);
      expect(m.noNeighborOverlap, `${label} ${m.id}: no neighbor overlap`).toBe(true);
      expect(m.childrenOverlap, `${label} ${m.id}: heading and secondary do not overlap`).toBe(false);
      expect(m.secondaryVisibleAtPoint, `${label} ${m.id}: secondary not covered`).toBe(true);
    }

    const overviewCallsBefore = broker.state.apiCalls.filter((c) => c.endpoint === 'overview').length;
    await page.locator('#refresh-overview-btn').click();
    await expect
      .poll(() => broker.state.apiCalls.filter((c) => c.endpoint === 'overview').length)
      .toBeGreaterThan(overviewCallsBefore);
  }

  test('matches mobile (390x844) and desktop (1280x900) layout geometry and captures comparison screenshots', { tag: '@firefox' }, async ({ page }, testInfo) => {
    const broker = startContractFake();
    const { url: brokerUrl } = await broker.start();
    const shotDir = makeTempSync('private-secret-shots-');
    const browserTag = testInfo.project.name || 'chromium';

    try {
      // Mobile signed-out state
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto(brokerUrl);
      await expect(page.locator('#signin-section')).toBeVisible();
      await expect(page.locator('#workspace')).toBeHidden();
      await expect(page.locator('#owner-grid')).toBeHidden();
      await page.screenshot({ path: path.join(shotDir, `${browserTag}-mobile-signed-out-390x844.png`), fullPage: false });

      // Mobile entry with single operation + active key strip anchored near bottom of 844px
      await page.fill('#owner-credential', broker.state.validCredential);
      await page.click('#signin-submit');
      await page.fill('#code-input', 'SINGLE-1');
      await page.click('#code-load-btn');
      await expect(page.locator('#secret-form')).toBeVisible();

      const mobileChecks = await page.evaluate(() => {
        const destCard = document.querySelector('#dest-details').closest('.panel-card').getBoundingClientRect();
        const secretCard = document.getElementById('secret-form').getBoundingClientRect();
        const strip = document.getElementById('mobile-active-strip').getBoundingClientRect();
        const divider = document.querySelector('.state-divider').getBoundingClientRect();
        const codeTitle = document.querySelector('.code-title').getBoundingClientRect();
        const expTag = document.getElementById('request-expiry').getBoundingClientRect();
        const toolBox = document.querySelector('.dest-row-tool').getBoundingClientRect();
        const machineBox = document.querySelector('.dest-row-machine').getBoundingClientRect();
        const originBox = document.querySelector('.dest-row-origin').getBoundingClientRect();
        const keyBox = document.querySelector('.dest-row-key').getBoundingClientRect();
        const opsText = document.getElementById('dest-ops-list').innerText;
        const hasOpDetails = Boolean(document.querySelector('#dest-ops-list .op-details summary'));
        const text = document.body.innerText;
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
          cardGap: secretCard.top - destCard.bottom,
          pasteCardTop: secretCard.top,
          stripVisibleAbove844: strip.height > 0 && strip.bottom <= 844,
          stripNearBottom844: strip.bottom >= 760 && strip.top > secretCard.bottom,
          dividerBelowViewport: divider.top >= 844,
          hasSingleOpMethodPath: opsText.includes('GET') && opsText.includes('/v1/status'),
          hasOpDetails,
          expiryBesideHeading: Math.abs(codeTitle.top - expTag.top) < 12 && expTag.left > codeTitle.left,
          mobileGridOrderOk: (
            Math.abs(toolBox.top - machineBox.top) < 4
            && toolBox.left < machineBox.left
            && originBox.top > toolBox.bottom
            && Math.abs(originBox.top - keyBox.top) < 4
            && originBox.left < keyBox.left
          ),
          hasInternalUuid: /00000000-0000-4000-8000-/.test(text),
        };
      });
      expect(mobileChecks.overflowX).toBe(false);
      expect(mobileChecks.cardGap).toBeGreaterThanOrEqual(8);
      expect(mobileChecks.pasteCardTop).toBeLessThanOrEqual(440);
      expect(mobileChecks.stripVisibleAbove844).toBe(true);
      expect(mobileChecks.stripNearBottom844).toBe(true);
      expect(mobileChecks.dividerBelowViewport).toBe(true);
      expect(mobileChecks.hasSingleOpMethodPath).toBe(true);
      expect(mobileChecks.hasOpDetails).toBe(true);
      expect(mobileChecks.expiryBesideHeading).toBe(true);
      expect(mobileChecks.mobileGridOrderOk).toBe(true);
      expect(mobileChecks.hasInternalUuid).toBe(false);

      await page.screenshot({ path: path.join(shotDir, `${browserTag}-mobile-entry-390x844.png`), fullPage: false });

      // Multi-op / expanded details on mobile keeps inputs, keyboard focus, and strip accessible without overlap.
      await page.click('#code-change-btn');
      await page.fill('#code-input', '7K4M-9P2X');
      await page.click('#code-load-btn');
      await page.locator('#dest-ops-list .op-details summary').first().click();
      await page.locator('#secret-input').focus();
      const longScopeChecks = await page.evaluate(() => {
        const secretBox = document.getElementById('secret-form').getBoundingClientRect();
        const stripBox = document.getElementById('mobile-active-strip').getBoundingClientRect();
        return {
          focusedSecret: document.activeElement && document.activeElement.id === 'secret-input',
          noOverlap: stripBox.top >= secretBox.bottom,
          scrollable: document.documentElement.scrollHeight > window.innerHeight,
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
        };
      });
      expect(longScopeChecks.focusedSecret).toBe(true);
      expect(longScopeChecks.noOverlap).toBe(true);
      expect(longScopeChecks.scrollable).toBe(true);
      expect(longScopeChecks.overflowX).toBe(false);

      // Mobile active removal via compact strip
      await page.click('#mobile-active-remove');
      await expect(page.locator('#global-banner')).toContainText('Active key removed');
      await expect(page.locator('#mobile-active-strip')).toBeHidden();
      await page.screenshot({ path: path.join(shotDir, `${browserTag}-mobile-active-removal-390x844.png`), fullPage: false });

      // Restore active grant for desktop screenshot of 3 overview panels + recent submissions below
      broker.state.tools[0].active_grant = {
        grant_id: '00000000-0000-4000-8000-000000000401',
        expires_at: Date.now() + 7 * 3600 * 1000,
      };
      await page.click('#refresh-overview-btn');
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.fill('#code-input', 'SINGLE-1');
      await page.click('#code-load-btn');
      await expect(page.locator('#secret-form')).toBeVisible();
      await expect(page.locator('#signin-status-panel')).toBeVisible();
      await expect(page.locator('#proposals-panel')).toBeVisible();
      await expect(page.locator('#tools-list').getByRole('button', { name: 'Remove key' })).toBeVisible();

      const desktopChecks = await page.evaluate(() => {
        const secretBox = document.getElementById('secret-form').getBoundingClientRect();
        const signinBox = document.getElementById('signin-status-panel').getBoundingClientRect();
        const propPanel = document.getElementById('proposals-panel');
        const propBox = propPanel.getBoundingClientRect();
        const toolsPanel = document.getElementById('tools-panel');
        const toolsBox = toolsPanel.getBoundingClientRect();
        const receiptsBox = document.getElementById('receipts-panel').getBoundingClientRect();
        const signoutBtn = document.getElementById('overview-signout-btn').getBoundingClientRect();
        const approveBtn = propPanel.querySelector('.btn.primary').getBoundingClientRect();
        const rejectBtn = Array.from(propPanel.querySelectorAll('.btn')).find((b) => b.textContent.trim() === 'Reject').getBoundingClientRect();
        const removeBtn = document.querySelector('#tools-list .btn.danger').getBoundingClientRect();
        const toolBox = document.querySelector('.dest-row-tool').getBoundingClientRect();
        const originBox = document.querySelector('.dest-row-origin').getBoundingClientRect();
        const machineBox = document.querySelector('.dest-row-machine').getBoundingClientRect();
        const keyBox = document.querySelector('.dest-row-key').getBoundingClientRect();
        const propText = propPanel.innerText;
        const panelHeights = [signinBox.height, propBox.height, toolsBox.height];
        return {
          overflowX: document.documentElement.scrollWidth > window.innerWidth,
          pasteCardTop: secretBox.top,
          pasteCardBottom: secretBox.bottom,
          panelTops: [signinBox.top, propBox.top, toolsBox.top],
          panelBottoms: [signinBox.bottom, propBox.bottom, toolsBox.bottom],
          panelHeights,
          panelHeightSpread: Math.max(...panelHeights) - Math.min(...panelHeights),
          threePanelsInOrder: (
            signinBox.left < propBox.left
            && propBox.left < toolsBox.left
            && Math.abs(signinBox.top - propBox.top) < 10
            && Math.abs(propBox.top - toolsBox.top) < 10
          ),
          maxPanelBottom: Math.max(signinBox.bottom, propBox.bottom, toolsBox.bottom),
          approvalGateExplained: /approve the destination before the paste field appears/i.test(propText),
          hasProposalMethodPathAndDetails: (
            propText.includes('POST')
            && propText.includes('/hooks')
            && Boolean(propPanel.querySelector('.op-details summary'))
          ),
          signoutVisibleInPanel: signoutBtn.height > 0 && signoutBtn.bottom <= signinBox.bottom,
          approveRejectVisibleInPanel: (
            approveBtn.height > 0
            && approveBtn.bottom <= propBox.bottom
            && rejectBtn.height > 0
            && rejectBtn.bottom <= propBox.bottom
          ),
          receiptsBelowPanels: receiptsBox.top >= Math.max(signinBox.bottom, propBox.bottom, toolsBox.bottom) - 1,
          desktopGridOrderOk: (
            Math.abs(toolBox.top - originBox.top) < 4
            && toolBox.left < originBox.left
            && originBox.left < machineBox.left
            && machineBox.left < keyBox.left
          ),
          removeVisibleInPanel: removeBtn.height > 0 && removeBtn.bottom <= toolsBox.bottom,
        };
      });
      expect(desktopChecks.overflowX).toBe(false);
      expect(Math.abs(desktopChecks.pasteCardTop - 403)).toBeLessThanOrEqual(8);
      expect(Math.abs(desktopChecks.pasteCardBottom - 556)).toBeLessThanOrEqual(8);
      for (const top of desktopChecks.panelTops) {
        expect(Math.abs(top - 600)).toBeLessThanOrEqual(8);
      }
      for (const bottom of desktopChecks.panelBottoms) {
        expect(Math.abs(bottom - 799)).toBeLessThanOrEqual(8);
      }
      for (const h of desktopChecks.panelHeights) {
        expect(Math.abs(h - 199)).toBeLessThanOrEqual(8);
      }
      expect(desktopChecks.panelHeightSpread).toBeLessThanOrEqual(1);
      expect(desktopChecks.threePanelsInOrder).toBe(true);
      expect(desktopChecks.maxPanelBottom).toBeLessThanOrEqual(810);
      expect(desktopChecks.approvalGateExplained).toBe(true);
      expect(desktopChecks.hasProposalMethodPathAndDetails).toBe(true);
      expect(desktopChecks.signoutVisibleInPanel).toBe(true);
      expect(desktopChecks.approveRejectVisibleInPanel).toBe(true);
      expect(desktopChecks.receiptsBelowPanels).toBe(true);
      expect(desktopChecks.desktopGridOrderOk).toBe(true);
      expect(desktopChecks.removeVisibleInPanel).toBe(true);

      await page.screenshot({ path: path.join(shotDir, `${browserTag}-desktop-controls-1280x900.png`), fullPage: false });
      await assertOwnerHeadersContained(page, broker, 'desktop-1280-short');

      // Expanded Operation details on desktop in both step 1 and proposal overview stay contained with no horizontal overflow.
      await page.locator('#dest-ops-list .op-details summary').first().click();
      await expect(page.locator('#dest-ops-list .op-schema').first()).toContainText('get_status');
      await page.locator('#proposals-panel .op-details summary').first().click();
      await expect(page.locator('#proposals-panel .op-schema').first()).toContainText('send_hook');
      const expandedOverflow = await page.evaluate(() => ({
        overflowX: document.documentElement.scrollWidth > window.innerWidth,
        propListScrollable: document.getElementById('proposals-list').scrollHeight > document.getElementById('proposals-list').clientHeight,
      }));
      expect(expandedOverflow.overflowX).toBe(false);
      expect(expandedOverflow.propListScrollable).toBe(true);
      await page.locator('#proposals-panel .op-details summary').first().click();
      await page.locator('#dest-ops-list .op-details summary').first().click();

      // 720x900 desktop breakpoint on normal short view: 3 columns in order, headers contained, Refresh usable
      await page.setViewportSize({ width: 820, height: 900 });
      await assertOwnerHeadersContained(page, broker, 'desktop-820-short');
      await page.setViewportSize({ width: 720, height: 900 });
      await assertOwnerHeadersContained(page, broker, 'desktop-720-short');
      await page.screenshot({ path: path.join(shotDir, `${browserTag}-desktop-720x900.png`), fullPage: false });

      // Emit shotDir for inspection in test output.
      console.log(`SHOT_DIR[${browserTag}]=${shotDir}`);
    } finally {
      await broker.close();
    }
  });

  test('wraps long unbroken operation paths and IDs without horizontal overflow across desktop (1280px, 720px) and mobile (390px)', { tag: '@firefox' }, async ({ page }) => {
    const broker = startContractFake();
    const longReadOp = {
      id: 'list_organization_reports_for_the_monthly_billing_reconciliation',
      method: 'GET',
      path: '/v1/organizations/{organization_id}/reconciliation/monthly-billing-reports',
      arguments: {
        path: { organization_id: { type: 'string', required: true } },
        query: { include_archived_organization_invoices: { type: 'boolean', required: false } },
      },
      response: [['records', null, 'monthly_invoice_reconciliation_identifier']],
    };
    const unbrokenWriteOp = {
      id: 'unbroken_operation_identifier_without_whitespace_or_hyphens_1234567890',
      method: 'POST',
      path: '/v1/unbrokenorganizationreconciliationbillingreportsendpointwithverylongsegment/submit',
      arguments: {
        body: { deliver_monthly_reconciliation_summary: { type: 'boolean', required: true } },
      },
      response: [['delivery', 'reconciliation_submission_identifier']],
    };
    broker.state.tools.push({
      tool_id: 'tool-long-ops',
      revision: 1,
      label: 'Long operation metadata tool',
      origin: 'https://api.long-metadata.example.com:8443',
      credential: { type: 'bearer' },
      enabled: true,
      operations: [longReadOp, unbrokenWriteOp],
      active_grant: {
        grant_id: '00000000-0000-4000-8000-000000000499',
        expires_at: Date.now() + 7 * 3600 * 1000,
      },
    });
    broker.state.requests['LONG-OPS-1'] = {
      admission_id: '00000000-0000-4000-8000-000000000901',
      why: 'Verify long unbroken operation path and ID wrapping in approved review.',
      operation_id: unbrokenWriteOp.id,
      deadline: Date.now() + 50 * 60 * 1000,
      created_at: Date.now() - 5 * 60 * 1000,
      state: 'pending',
      tool_id: 'tool-long-ops',
    };
    broker.state.proposals = Array.from({ length: 6 }, (_, idx) => ({
      proposal_id: `00000000-0000-4000-8000-0000000008${String(idx + 1).padStart(2, '0')}`,
      tool_id: `00000000-0000-4000-8000-0000000007${String(idx + 1).padStart(2, '0')}`,
      base_revision: null,
      label: `Pending long metadata destination ${idx + 1}`,
      origin: `https://pending-${idx + 1}.example.com`,
      credential: { type: 'bearer' },
      operations: [longReadOp, unbrokenWriteOp],
      created_at: Date.now() - (6 - idx) * 60000,
    }));

    const { url: brokerUrl } = await broker.start();
    try {
      await page.setViewportSize({ width: 1280, height: 900 });
      await page.goto(brokerUrl);
      await page.fill('#owner-credential', broker.state.validCredential);
      await page.click('#signin-submit');
      await expect(page.locator('#workspace')).toBeVisible();

      await page.fill('#code-input', 'LONG-OPS-1');
      await page.click('#code-load-btn');
      await expect(page.locator('#secret-form')).toBeVisible();

      const assertNoHorizontalOverflow = async (label) => {
        const metrics = await page.evaluate(() => {
          const selectors = ['#dest-ops-list', '#proposals-list', '#tools-list', '#receipts-list'];
          const containers = {};
          for (const sel of selectors) {
            const el = document.querySelector(sel);
            containers[sel] = {
              clientWidth: el.clientWidth,
              scrollWidth: el.scrollWidth,
              clientHeight: el.clientHeight,
              scrollHeight: el.scrollHeight,
            };
          }
          const propBox = document.getElementById('proposals-panel').getBoundingClientRect();
          const propListBox = document.getElementById('proposals-list').getBoundingClientRect();
          const opSpill = [...document.querySelectorAll('#proposals-list .op-item, #proposals-list .op-head, #proposals-list .op-details')].map((el) => {
            const r = el.getBoundingClientRect();
            return { className: el.className, right: r.right, panelRight: propBox.right, listRight: propListBox.right };
          });
          return {
            docOverflow: document.documentElement.scrollWidth - window.innerWidth,
            containers,
            maxRightDelta: Math.max(0, ...opSpill.map((o) => o.right - o.panelRight)),
          };
        });
        expect(metrics.docOverflow, `${label}: docOverflow`).toBeLessThanOrEqual(1);
        expect(metrics.maxRightDelta, `${label}: op spill past panel`).toBeLessThanOrEqual(1);
        for (const [sel, box] of Object.entries(metrics.containers)) {
          expect(box.scrollWidth, `${label}: ${sel} scrollWidth <= clientWidth + 1`).toBeLessThanOrEqual(box.clientWidth + 1);
        }
        return metrics;
      };

      // 1280x900 collapsed state
      await assertNoHorizontalOverflow('desktop-1280-collapsed');
      const reviewHeadText = await page.locator('#dest-ops-list').innerText();
      expect(reviewHeadText).toContain(longReadOp.path);
      expect(reviewHeadText).toContain(longReadOp.id);
      expect(reviewHeadText).toContain(unbrokenWriteOp.path);
      expect(reviewHeadText).toContain(unbrokenWriteOp.id);

      const propHeadText = await page.locator('#proposals-list .row-card').first().innerText();
      expect(propHeadText).toContain(longReadOp.path);
      expect(propHeadText).toContain(longReadOp.id);
      expect(propHeadText).toContain(unbrokenWriteOp.path);
      expect(propHeadText).toContain(unbrokenWriteOp.id);

      // 1280x900 expanded state in both approved review and proposal overview
      await page.locator('#dest-ops-list .op-details summary').nth(1).click();
      expect(JSON.parse(await page.locator('#dest-ops-list details[open] .op-schema').textContent())).toEqual(unbrokenWriteOp);
      await page.locator('#proposals-list .row-card').first().locator('.op-details summary').nth(0).click();
      await page.locator('#proposals-list .row-card').first().locator('.op-details summary').nth(1).click();
      const expandedSchemas = await page.locator('#proposals-list .row-card').first().locator('details[open] .op-schema').allTextContents();
      expect(JSON.parse(expandedSchemas[0])).toEqual(longReadOp);
      expect(JSON.parse(expandedSchemas[1])).toEqual(unbrokenWriteOp);
      await assertNoHorizontalOverflow('desktop-1280-expanded');

      // 720x900 desktop breakpoint (3-column grid active, narrowest desktop width)
      await page.setViewportSize({ width: 720, height: 900 });
      const bp720Cols = await page.evaluate(() => {
        const s = document.getElementById('signin-status-panel').getBoundingClientRect();
        const p = document.getElementById('proposals-panel').getBoundingClientRect();
        const t = document.getElementById('tools-panel').getBoundingClientRect();
        return { sameRow: Math.abs(s.top - p.top) < 5 && Math.abs(p.top - t.top) < 5, ordered: s.left < p.left && p.left < t.left };
      });
      expect(bp720Cols.sameRow).toBe(true);
      expect(bp720Cols.ordered).toBe(true);
      await assertNoHorizontalOverflow('desktop-720-expanded');
      await assertOwnerHeadersContained(page, broker, 'desktop-720-long');

      // 390x844 mobile width
      await page.setViewportSize({ width: 390, height: 844 });
      await assertNoHorizontalOverflow('mobile-390-expanded');

      // Back to 1280x900: verify vertical scrolling, Reject, and Approve destination still work on long lists
      await page.setViewportSize({ width: 1280, height: 900 });
      const lastCard = page.locator('#proposals-list .row-card').last();
      await lastCard.scrollIntoViewIfNeeded();
      const scrollCheck = await page.locator('#proposals-list').evaluate((el) => ({
        scrollTop: el.scrollTop,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
      }));
      expect(scrollCheck.scrollHeight).toBeGreaterThan(scrollCheck.clientHeight);
      expect(scrollCheck.scrollTop).toBeGreaterThan(0);

      await lastCard.getByRole('button', { name: 'Reject' }).click();
      await expect(page.locator('#proposals-list .row-card')).toHaveCount(5);

      await page.locator('#proposals-list .row-card').first().scrollIntoViewIfNeeded();
      await page.locator('#proposals-list .row-card').first().getByRole('button', { name: 'Approve destination' }).click();
      await expect(page.locator('#proposals-list .row-card')).toHaveCount(4);
    } finally {
      await broker.close();
    }
  });
});
