'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const http = require('node:http');
const { test, expect } = require('@playwright/test');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'self'; sandbox";
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEUlEQVR4nGP4z8AARAxg8j8AG/ID/fPnS7EAAAAASUVORK5CYII=', 'base64');
test.use({ viewport: { width: 390, height: 844 } });
let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.beforeEach(async ({ page }) => { await ctx.reset(); ctx.machine.uploadsDir = path.join(ctx.state, 'uploads'); await signIn(page, ctx); });
test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));
test.afterAll(async () => { await ctx?.close(); });

test('forms and static sandboxed HTML render without overflow or network', async ({ page }) => {
  const requests = [];
  const recorder = http.createServer((req, res) => { requests.push(req.url); res.end('unexpected'); });
  await new Promise((resolve) => recorder.listen(0, '127.0.0.1', resolve));
  try {
    const made = await ctx.make({ cli: 'claude' });
    const worktree = path.join(ctx.state, 'worktree');
    const dir = path.join(worktree, 'docs/plans/dark/graphs'); await fs.mkdir(dir, { recursive: true });
    const forms = {
      timeline: { form: 'timeline', explanation: 'Timeline explanation', events: [{ when: 'Today', label: 'Start', detail: 'Details' }] },
      change: { form: 'before-after', explanation: 'Change explanation', before: { items: ['Old'] }, after: { items: ['New'] } },
      layers: { form: 'layers', explanation: 'Layers explanation', layers: [{ label: 'Top' }] },
      compare: { form: 'side-by-side', explanation: 'Compare explanation', columns: [{ title: 'One', items: ['A'] }, { title: 'Two', items: ['B'] }] },
      invalid: { form: 'timeline', explanation: 'Invalid', events: [] },
    };
    const url = `http://127.0.0.1:${recorder.address().port}`;
    await fs.writeFile(path.join(dir, 'custom.html'), `<meta http-equiv="refresh" content="0;url=${url}/refresh"><style>#proof { color: rgb(1, 2, 3) }</style><link rel="stylesheet" href="${url}/style"><script>fetch('${url}/script')</script><img src="${url}/image"><p id="proof">Sandbox proof</p>`);
    for (const [name, value] of Object.entries(forms)) await fs.writeFile(path.join(dir, name + '.json'), JSON.stringify(value));
    await ctx.patch(made.id, (t) => { t.worktree = worktree; t.slug = 'dark'; });
    for (const name of Object.keys(forms)) await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: name, title: name, format: 'form' });
    await ctx.post(made.id, { kind: 'diagram', plan: 'dark', graph: 'custom', title: 'Custom HTML', format: 'html' });
    const response = page.waitForResponse((r) => r.url().includes('/artifact-html?'));
    await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
    expect((await response).headers()['content-security-policy']).toBe(CSP);
    for (const name of ['Timeline explanation', 'Change explanation', 'Layers explanation', 'Compare explanation']) await expect(page.getByText(name)).toBeVisible();
    await expect(page.getByText('This artifact could not be drawn')).toBeVisible();
    const frame = page.frameLocator('iframe[title="Custom HTML"]');
    await expect(frame.locator('#proof')).toHaveText('Sandbox proof');
    await expect(frame.locator('#proof')).toHaveCSS('color', 'rgb(1, 2, 3)');
    await page.waitForTimeout(500); expect(requests).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  } finally { await new Promise((resolve) => recorder.close(resolve)); }
});

test('paste uploads bytes, oversize is refused, and image cards respect archive', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#msg')).toBeEnabled();
  await page.locator('#msg').evaluate((node, bytes) => {
    const transfer = new DataTransfer(); transfer.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }));
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: transfer }); node.dispatchEvent(event);
  }, [...png]);
  await expect(page.locator('.attachment-chip')).toContainText('pasted-');
  const thumb = page.locator('.attachment-chip img.attachment-thumb');
  await expect.poll(() => thumb.evaluate((n) => n.naturalWidth)).toBeGreaterThan(0);
  const msg = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/messages'));
  await page.locator('#send').click();
  const text = (await msg).postDataJSON().text; const match = text.match(/^\[attached: (.+)\]$/); expect(match).toBeTruthy();
  expect(await fs.readFile(match[1])).toEqual(png);
  const preview = page.locator('.sent-attachments .sent-image img'); await expect(preview).toBeVisible();
  await expect.poll(() => preview.evaluate((n) => n.naturalWidth)).toBeGreaterThan(0);
  await expect(page.locator('#chat')).not.toContainText('[attached:');
  const before = ctx.machine.calls.filter((c) => c.path === '/v1/uploads').length;
  await page.locator('#attachment-input').setInputFiles({ name: 'large.bin', mimeType: 'application/octet-stream', buffer: Buffer.alloc(25 * 1024 * 1024 + 1) });
  await expect(page.locator('#attachment-error')).toHaveText('large.bin is over 25 MB');
  expect(ctx.machine.calls.filter((c) => c.path === '/v1/uploads')).toHaveLength(before);
  await ctx.post(made.id, { kind: 'image', path: match[1], title: 'Screenshot' });
  const img = page.locator('img.card-image'); await expect(img).toBeVisible(); await expect.poll(() => img.evaluate((n) => n.naturalWidth)).toBeGreaterThan(0);
  await ctx.patch(made.id, (t) => { t.archived = true; });
  const requested = []; page.on('request', (r) => { if (r.url().includes('/files/')) requested.push(r.url()); });
  await page.reload(); await expect(page.getByText('Image removed when the thread was archived')).toBeVisible(); expect(requested).toEqual([]);
});

test('attached and sent images open in a popup and every way of closing returns to the same place', { tag: '@firefox' }, async ({ page, context }) => {
  const made = await ctx.make({ cli: 'claude' });
  const dir = path.join(ctx.machine.uploadsDir, made.id);
  const file = path.join(dir, '1-shot.png');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, png);
  const start = Date.now() - 3600000, at = (n) => new Date(start + n * 1000).toISOString();
  await ctx.timedTranscript(made.id, [...Array.from({ length: 30 }, (_, i) => ['human', `before ${i}`, at(i)]), ['human', `look\n\n[attached: ${file}]`, at(30)],
    ...Array.from({ length: 30 }, (_, i) => ['human', `after ${i}`, at(31 + i)])]);
  await ctx.post(made.id, { kind: 'image', path: file, title: 'Screenshot' });
  const url = `${ctx.server.url}/app/thread?id=${made.id}`;
  await page.goto(url);
  const attached = page.locator('a.sent-image'), popup = page.locator('dialog.ip');
  await attached.scrollIntoViewIfNeeded(); // a lazy image loads once it is near the screen
  await expect.poll(() => attached.locator('img').evaluate((n) => n.naturalWidth)).toBeGreaterThan(0);
  await attached.scrollIntoViewIfNeeded();
  const top = () => attached.evaluate((n) => Math.round(n.getBoundingClientRect().top));
  const before = await top();
  const ways = {
    button: () => popup.getByRole('button', { name: 'Close' }).click(),
    escape: () => page.keyboard.press('Escape'),
    back: () => page.goBack(),
  };
  for (const [way, close] of Object.entries(ways)) {
    await attached.click();
    await expect(popup, way).toBeVisible();
    await expect(popup.locator('.ip-title')).toHaveText('shot.png');
    await expect(popup.getByRole('link', { name: 'Download' })).toHaveAttribute('download', 'shot.png');
    await expect.poll(() => popup.locator('.picture-viewport').getAttribute('data-zoom')).toBe('1.0000');
    await popup.getByRole('button', { name: 'Zoom in' }).click();
    await expect(popup.locator('.picture-viewport')).toHaveAttribute('data-zoom', '1.2500');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await close();
    await expect(popup, way).toHaveCount(0);
    expect(page.url()).toBe(url);
    await expect(attached).toBeFocused();
    expect(Math.abs(await top() - before), way).toBeLessThanOrEqual(1);
  }
  await page.locator('a:has(> img.card-image)').click();
  await expect(popup.locator('.ip-title')).toHaveText('Screenshot');
  await page.keyboard.press('Escape');
  await expect(popup).toHaveCount(0);
  expect(context.pages()).toHaveLength(1);
  const [tab] = await Promise.all([context.waitForEvent('page'), attached.click({ modifiers: ['ControlOrMeta'] })]);
  await tab.close();
  await expect(popup).toHaveCount(0);
});

test('archiving redraws an open image card without reloading', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const dir = path.join(ctx.machine.uploadsDir, made.id);
  const file = path.join(dir, '1-shot.png');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, png);
  await ctx.post(made.id, { kind: 'image', path: file, title: 'Screenshot' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  const img = page.locator('img.card-image');
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
  await ctx.patch(made.id, (t) => { t.archived = true; });
  await expect(page.getByText('Image removed when the thread was archived')).toBeVisible({ timeout: 10000 });
  await expect(img).toHaveCount(0);
});

test('reopening a thread reuses its downloaded image', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  const dir = path.join(ctx.machine.uploadsDir, made.id);
  const file = path.join(dir, '1-shot.png');
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(file, png);
  await ctx.post(made.id, { kind: 'image', path: file, title: 'Screenshot' });
  const threadUrl = `${ctx.server.url}/app/thread?id=${made.id}`;
  const img = page.getByRole('img', { name: 'Screenshot' });
  const transferred = () => img.evaluate((node) => performance.getEntriesByName(node.src).at(-1)?.transferSize);

  await page.goto(threadUrl);
  await expect.poll(() => img.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(transferred).toBeGreaterThan(0);

  await page.goto(`${ctx.server.url}/app/threads`);
  await page.goto(threadUrl);
  await expect.poll(() => img.evaluate((node) => node.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(transferred).toBe(0);

  const direct = await img.evaluate(async (node) => {
    const response = await fetch(node.src);
    return { status: response.status, cache: response.headers.get('cache-control') };
  });
  expect(direct).toEqual({ status: 200, cache: 'no-store' });
});

test('attachments stay fixed during upload and are sent in order', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#msg')).toBeEnabled();
  await page.locator('#attachment-input').setInputFiles([
    { name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('first') },
    { name: 'second.txt', mimeType: 'text/plain', buffer: Buffer.from('second') },
  ]);
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  let started;
  const uploadStarted = new Promise((resolve) => { started = resolve; });
  await page.route('**/uploads?name=first.txt', async (route) => { started(); await held; await route.continue(); });
  const message = page.waitForRequest((r) => r.method() === 'POST' && r.url().endsWith('/messages'));
  await page.locator('#send').click();
  try {
    await uploadStarted;
    const remove = page.getByRole('button', { name: 'Remove first.txt' });
    await expect(remove).toBeDisabled();
    await remove.evaluate((button) => button.click());
    await expect(page.locator('.attachment-chip')).toHaveCount(2);
    await expect(page.locator('#msg')).toBeDisabled();
  } finally { release(); }
  expect((await message).postDataJSON().text).toMatch(/^\[attached: .*first\.txt\]\n\[attached: .*second\.txt\]$/);
  await expect(page.locator('.attachment-chip')).toHaveCount(0);
  await expect(page.locator('.sent-attachments .sent-file')).toHaveText(['first.txt', 'second.txt']);
});

test('upload app error shows detail and preserves the draft', async ({ page }) => {
  const made = await ctx.make({ cli: 'claude' });
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}`);
  await expect(page.locator('#msg')).toBeEnabled();
  await page.locator('#msg').fill('Keep this text');
  await page.locator('#attachment-input').setInputFiles({ name: 'first.txt', mimeType: 'text/plain', buffer: Buffer.from('first') });
  let messages = 0;
  page.on('request', (r) => { if (r.method() === 'POST' && r.url().endsWith('/messages')) messages++; });
  await page.route('**/uploads?name=first.txt', (route) => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'app-error', detail: 'no live lead or thread is archived' }) }));
  await page.locator('#send').click();
  await expect(page.getByText('Upload failed: no live lead or thread is archived')).toBeVisible();
  await expect(page.locator('#msg')).toHaveValue('Keep this text');
  await expect(page.locator('.attachment-chip')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Remove first.txt' })).toBeEnabled();
  expect(messages).toBe(0);
});
