'use strict';

// Run a command cards on the thread page (docs/plans/user-run-commands, S5 and S6): the second
// tap before Run, every state, the withdrawn card, the press bubble and phone-width scrolling.
const { test, expect } = require('@playwright/test');
const { machinePost } = require('./helpers/app.js');
const { startWorld, signIn } = require('./helpers/app-threads-world');

const command = (extra = {}) => ({
  kind: 'command',
  command: 'systemctl --user restart thing',
  does: 'Restarts the thing.',
  why: 'My tool blocks it.',
  ...extra,
});

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });

test.describe('run a command cards', () => {
  test.use({ viewport: { width: 390, height: 800 } });
  test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });
  test.afterEach(async ({ page }) => page.unrouteAll({ behavior: 'ignoreErrors' }));

  const open = (page, id) => page.goto(`${ctx.server.url}/app/thread?id=${id}`);
  async function waiting(page, extra) {
    const made = await ctx.make({ cli: 'claude' });
    const posted = await ctx.post(made.id, command(extra));
    await open(page, made.id);
    const card = page.locator(`#card-${posted.id}`);
    await expect(card).toHaveAttribute('data-state', 'waiting');
    return { made, id: posted.id, card };
  }
  // Records every press the page sends; each is answered by `answer`, never by the hub.
  async function presses(page, answer) {
    const sent = [];
    await page.route('**/cards/*/press', async (route) => {
      sent.push(route.request().postDataJSON());
      await answer(route);
    });
    return sent;
  }
  const json = (route, status, body) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const buttons = (card) => card.locator('.actions button');

  test('1 a waiting card shows the heading, command, facts and three buttons', async ({ page }) => {
    const { card } = await waiting(page);
    const heading = card.locator('.eyebrow').first();
    await expect(heading).toHaveText('Run a command');
    await expect(heading).toHaveClass(/warn/);
    await expect(card.locator('pre.sudo-command')).toHaveText('systemctl --user restart thing');
    await expect(card.locator('.sudo-facts .eyebrow')).toHaveText(['What it does', 'Why']);
    await expect(card.locator('.sudo-facts p')).toHaveText(['Restarts the thing.', 'My tool blocks it.']);
    await expect(buttons(card)).toHaveText(['Run', 'Decline', 'Talk about it']);
    await expect(card.getByRole('button', { name: 'Run', exact: true })).toHaveClass('primary');
    await expect(card.getByRole('button', { name: 'Decline' })).toHaveClass('danger');
  });

  test('2 Run asks first and sends nothing; Cancel goes back', async ({ page }) => {
    const { card } = await waiting(page);
    const sent = await presses(page, (route) => json(route, 202, {}));
    await card.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(card.locator('.command-ask')).toHaveText('Run it now?');
    await expect(buttons(card)).toHaveText(['Yes, run it', 'Cancel']);
    expect(sent).toEqual([]);
    await card.getByRole('button', { name: 'Cancel' }).click();
    await expect(buttons(card)).toHaveText(['Run', 'Decline', 'Talk about it']);
    await expect(card.locator('.command-ask')).toHaveCount(0);
    expect(sent).toEqual([]);
  });

  test('3 Yes, run it sends run once, reading Starting… with the rest disabled', async ({ page }) => {
    const { card } = await waiting(page);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const sent = await presses(page, async (route) => { await held; await json(route, 202, {}); });
    await card.getByRole('button', { name: 'Run', exact: true }).click();
    await card.getByRole('button', { name: 'Yes, run it' }).click();
    await expect(buttons(card)).toHaveText(['Starting…', 'Decline', 'Talk about it']);
    for (const b of await buttons(card).all()) await expect(b).toBeDisabled();
    release();
    await expect(buttons(card)).toHaveText(['Run', 'Decline', 'Talk about it']);
    expect(sent).toEqual([{ action: 'run' }]);
  });

  test('4 Decline sends decline, reads Declining…, then the card shows Declined', async ({ page }) => {
    const { card } = await waiting(page);
    const sent = [];
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    // The real hub answers, so Declined comes from the stored card.
    await page.route('**/cards/*/press', async (route) => {
      sent.push(route.request().postDataJSON());
      await held;
      await route.continue();
    });
    await card.getByRole('button', { name: 'Decline' }).click();
    await expect(buttons(card)).toHaveText(['Run', 'Declining…', 'Talk about it']);
    for (const b of await buttons(card).all()) await expect(b).toBeDisabled();
    release();
    await expect(card).toHaveAttribute('data-state', 'declined');
    await expect(card.locator('.sudo-outcome')).toHaveText('Declined');
    await expect(card.locator('button')).toHaveCount(0);
    expect(sent).toEqual([{ action: 'decline' }]);
  });

  test('Talk about it sends talk and leaves the card waiting', async ({ page }) => {
    const { card } = await waiting(page);
    const sent = await presses(page, (route) => json(route, 202, {}));
    await card.getByRole('button', { name: 'Talk about it' }).click();
    await expect.poll(() => sent).toEqual([{ action: 'talk' }]);
    await expect(card.getByRole('button', { name: 'Talk about it' })).toBeEnabled();
    await expect(card).toHaveAttribute('data-state', 'waiting');
  });

  test('5 a 502 from Run shows its message above the three waiting buttons', async ({ page }) => {
    const { card } = await waiting(page);
    const message = "Couldn't start it on hub: no answer. Try again.";
    await presses(page, (route) => json(route, 502, { error: message }));
    await card.getByRole('button', { name: 'Run', exact: true }).click();
    await card.getByRole('button', { name: 'Yes, run it' }).click();
    const error = card.locator('.card-error');
    await expect(error).toHaveText(message);
    await expect(buttons(card)).toHaveText(['Run', 'Decline', 'Talk about it']);
    for (const b of await buttons(card).all()) await expect(b).toBeEnabled();
    await expect(card).toHaveAttribute('data-state', 'waiting');
    const [above, below] = await Promise.all([error.boundingBox(), card.locator('.actions').boundingBox()]);
    expect(above.y + above.height).toBeLessThanOrEqual(below.y + 1);
  });

  test('an archived thread disables the buttons', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const posted = await ctx.post(made.id, command());
    await ctx.patch(made.id, (x) => { x.archived = true; });
    await open(page, made.id);
    const card = page.locator(`#card-${posted.id}`);
    await expect(buttons(card)).toHaveText(['Run', 'Decline', 'Talk about it']);
    for (const b of await buttons(card).all()) await expect(b).toBeDisabled();
  });

  test('6 running, ran, truncated and failed states', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const ids = {};
    for (const name of ['running', 'ok', 'bad', 'failed']) ids[name] = (await ctx.post(made.id, command({ command: `echo ${name}` }))).id;
    const outcome = async (name, body) => {
      const res = await machinePost(ctx, '/machine/command-outcome', { id: ids[name], thread_id: made.id, delivery_id: `d-${name}`, ...body });
      expect(res.status).toBe(200);
    };
    await outcome('running', { state: 'running' });
    await outcome('ok', { state: 'ran', exit_code: 0, output: 'all good\nsecond line', truncated: true });
    await outcome('bad', { state: 'ran', exit_code: 2, output: 'it broke' });
    await outcome('failed', { state: 'failed', reason: 'timed out after 10 minutes', output: 'partial' });
    await open(page, made.id);
    const card = (name) => page.locator(`#card-${ids[name]}`);

    await expect(card('running').locator('.sudo-outcome')).toHaveText('Running…');
    await expect(card('running').locator('.eyebrow').first()).not.toHaveClass(/warn/);

    await expect(card('ok').locator('.sudo-outcome')).toHaveText('Ran: exit 0');
    await expect(card('ok').locator('.sudo-outcome')).not.toHaveClass(/bad/);
    expect(await card('ok').locator('.sudo-output').evaluate((n) => n.textContent)).toBe('all good\nsecond line');
    await expect(card('ok').locator('.sudo-cut')).toHaveText('Output cut');

    await expect(card('bad').locator('.sudo-outcome')).toHaveText('Ran: exit 2');
    await expect(card('bad').locator('.sudo-outcome')).toHaveClass(/bad/);
    await expect(card('bad').locator('.sudo-cut')).toHaveCount(0);

    await expect(card('failed').locator('.sudo-outcome')).toHaveText('Failed: timed out after 10 minutes');
    await expect(card('failed').locator('.sudo-output')).toHaveText('partial');

    for (const name of Object.keys(ids)) await expect(card(name).locator('button')).toHaveCount(0);
  });

  test('live running output updates on poll and shows the cut notice', async ({ page }) => {
    const { made, id, card } = await waiting(page);
    const update = async (fields) => ctx.patch(made.id, (x) => Object.assign(x.cards.find((c) => c.id === id), fields));
    await update({ state: 'running', output: 'partial', truncated: true });
    await expect(card.locator('p.sudo-outcome')).toHaveText('Running…');
    await expect(card.locator('pre.sudo-output')).toHaveText('partial');
    await expect(card.locator('p.dim.sudo-cut')).toHaveText('Output cut');
    await update({ output: 'partial\nmore' });
    await expect(card.locator('pre.sudo-output')).toHaveText('partial\nmore');
  });

  test('running output preserves bottom and earlier scroll positions on poll', async ({ page }) => {
    const { made, id, card } = await waiting(page);
    const lines = (n) => Array.from({ length: n }, (_, i) => `line ${i}`).join('\n');
    const update = async (output) => ctx.patch(made.id, (x) => Object.assign(x.cards.find((c) => c.id === id), { state: 'running', output }));
    await update(lines(100));
    const output = card.locator('pre.sudo-output');
    await expect(output).toHaveText(lines(100));
    await output.evaluate((n) => { n.scrollTop = n.scrollHeight; });
    await update(lines(120));
    await expect(output).toHaveText(lines(120));
    expect(await output.evaluate((n) => n.scrollHeight - n.scrollTop - n.clientHeight)).toBeLessThanOrEqual(1);
    await output.evaluate((n) => { n.scrollTop = 100; });
    expect(await output.evaluate((n) => n.scrollTop)).toBe(100);
    await update(lines(140));
    await expect(output).toHaveText(lines(140));
    expect(await output.evaluate((n) => n.scrollTop)).toBe(100);
  });

  test('expired command has no output or action buttons', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const posted = await ctx.post(made.id, command());
    await ctx.patch(made.id, (x) => Object.assign(x.cards.find((c) => c.id === posted.id),
      { state: 'expired', output: 'stale output', truncated: true }));
    await open(page, made.id);
    const card = page.locator(`#card-${posted.id}`);
    await expect(card.locator('p.sudo-outcome')).toHaveText('Expired');
    await expect(card.locator('.sudo-output, .sudo-cut, button')).toHaveCount(0);
  });

  test('7 a withdrawn card shows the withdrawn tag and no state or buttons', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const posted = await ctx.post(made.id, command());
    await ctx.patch(made.id, (x) => {
      Object.assign(x.cards.find((c) => c.id === posted.id), { state: 'declined', answered: true,
        retracted_at: new Date().toISOString(), retracted_by: 'lead', retracted_note: 'No longer needed' });
    });
    await open(page, made.id);
    const card = page.locator(`#card-${posted.id}`);
    await expect(card.locator('.answered-tag')).toContainText('Withdrawn · No longer needed');
    await expect(card).not.toContainText('Declined');
    await expect(card.locator('button')).toHaveCount(0);
  });

  test('8 a ran press bubble shows only its first line, sent or still queued', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const file = require('node:path').join(ctx.state, `${made.id}.jsonl`);
    await require('node:fs/promises').writeFile(file, JSON.stringify({ type: 'user', origin: { kind: 'human' },
      message: { role: 'user', content: '[card c1] ran: exit 0\nSENT-OUTPUT' } }) + '\n');
    await ctx.patch(made.id, (x) => {
      x.sessions[0].transcript_path = file;
      x.sessions[0].cli = 'claude';
      // A queued one is drawn by the page itself, not from the transcript.
      x.sessions[0].queue = [{ source: 'user', at: new Date().toISOString(), text: '[wc:assistant] [card c2] ran: exit 3\nQUEUED-OUTPUT' }];
      x.queues = { [x.sessions[0].name]: x.sessions[0].queue };
    });
    await open(page, made.id);
    await expect(page.locator('.bubble.human.card:not(.pending)')).toHaveText('ran: exit 0');
    const queued = page.locator('.bubble.human.card.pending');
    await expect(queued).toContainText('Your assistant: ran: exit 3');
    await expect(page.locator('body')).not.toContainText('OUTPUT');
  });

  test('9 a long command and long output do not widen the page at 390 px', async ({ page }) => {
    const made = await ctx.make({ cli: 'claude' });
    const long = `/usr/bin/tee /tmp/${'a'.repeat(600)}`;
    const posted = await ctx.post(made.id, command({ command: long }));
    const output = Array.from({ length: 80 }, (_, i) => `line ${i} ${'b'.repeat(300)}`).join('\n');
    const res = await machinePost(ctx, '/machine/command-outcome',
      { id: posted.id, thread_id: made.id, delivery_id: 'd', state: 'ran', exit_code: 0, output });
    expect(res.status).toBe(200);
    await open(page, made.id);
    const block = page.locator(`#card-${posted.id} .sudo-output`);
    await expect(block).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const own = await block.evaluate((n) => {
      n.scrollTop = 100;
      return { overflow: getComputedStyle(n).overflowY, taller: n.scrollHeight > n.clientHeight, height: n.clientHeight, moved: n.scrollTop };
    });
    expect(own.overflow).toBe('auto');
    expect(own.taller).toBe(true);
    expect(own.height).toBeLessThanOrEqual(320);
    expect(own.moved).toBe(100);
  });
});
