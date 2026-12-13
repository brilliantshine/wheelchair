'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { test, expect } = require('@playwright/test');
const { event } = require('./helpers/app');
const { startWorld, signIn } = require('./helpers/app-threads-world');

let ctx;
test.beforeAll(async () => { ctx = await startWorld({ allowReset: true }); });
test.afterAll(async () => { await ctx?.close(); });
test.beforeEach(async ({ page }) => { await ctx.reset(); await signIn(page, ctx); });

test('failed ordinary delivery offers the agent terminal and hands dismissal to recovery', async ({ page }) => {
  const made = await ctx.make();
  const name = `wc-${made.id}-worker`;
  const entry = { id: 'message-1', text: 'Retained message', source: 'app' };
  const payload = { version: 1, session_instance: 'instance-1', pane_generation: 1,
    chain_id: 'chain-1', attempt_id: 'chain-1', kind: 'initial', window_ms: 60000, text: entry.text };
  await ctx.patch(made.id, t => {
    t.sessions.push({ name, role: 'worker', cli: 'codex', provider: 'gpt', live: true, ready: true,
      turn_ended: true, session_instance: 'instance-1', pane_generation: 1, queue: [], retain_queue: true,
      _message_start_gate: 'chain-1', _message_start: { version: 1, chain_id: 'chain-1',
        session_instance: 'instance-1', target: name, entry, text: entry.text, current: 'chain-1',
        attempts: { 'chain-1': { payload, state: 'watching' } }, first_delivered: true, settled: false,
        ack_pending: false, automatic_used: true, consumed_cards: [], seen_negative: [], authorization: null } });
  });
  const verdict = await event(ctx, made.id, name, 'message-start-verdict', { delivery_id: 'verdict-1',
    version: 1, session_instance: 'instance-1', chain_id: 'chain-1', attempt_id: 'chain-1', state: 'unavailable' });
  expect(verdict.status).toBe(202);
  const read = async () => JSON.parse(await fs.readFile(path.join(ctx.state, 'threads', `${made.id}.json`), 'utf8'));
  const before = await read();
  const card = before.cards.find(c => c.reason === 'message_start_failed');
  expect(card).toBeTruthy();
  expect(card.answered).toBe(false);
  await page.goto(`${ctx.server.url}/app/thread?id=${made.id}#card-${card.id}`);
  const alert = page.locator(`#card-${card.id}`);
  await expect(alert).toContainText(name);
  await expect(alert).toContainText('Agents');
  await expect(alert.getByRole('link', { name: 'Open terminal' })).toHaveAttribute('href',
    `/wheelchair/app/terminal?name=${encodeURIComponent(name)}&thread=${encodeURIComponent(made.id)}`);
  if (process.env.WC_MESSAGE_START_CAPTURE) await page.screenshot({ path: process.env.WC_MESSAGE_START_CAPTURE });
  await alert.getByRole('button', { name: 'Dismiss' }).click();
  await expect.poll(async () => {
    const saved = await read();
    const c = saved.cards.find(item => item.id === card.id);
    const chain = saved.sessions.find(s => s.name === name)._message_start;
    return { answered: c.answered, by: c.resolved_by, note: c.resolved_note,
      consumed: chain.consumed_cards, authorization: chain.authorization };
  }).toEqual({ answered: true, by: 'user', note: 'Dismissed', consumed: [card.id],
    authorization: { card_id: card.id, attempt_id: null } });
});
