'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const sessions = require('../app/sessions');

async function scriptedFixture(t) {
  let now = 1_700_000_000_000;
  let hub = new Hub({
    stateDir: await makeTemp('message-start-s5-'),
    now: () => now,
    queueRetryInterval: 600_000,
  });
  await hub.init();
  t.after(() => hub.close());
  const thread = emptyThread({ machine: 'hub', project: '/tmp/project' });
  const target = {
    name: `wc-${thread.id}-worker`,
    role: 'worker',
    cli: 'codex',
    provider: 'gpt',
    live: true,
    ready: true,
    status: 'ready',
    turn_ended: true,
    session_instance: 'inst-1',
    pane_generation: 1,
    queue: [],
  };
  thread.sessions = [target];
  thread.queues = { [target.name]: target.queue };
  const calls = [];
  const result = (identity, state, extra) => ({
    version: 1,
    session_instance: identity.session_instance,
    chain_id: identity.chain_id,
    attempt_id: identity.attempt_id,
    state,
    ...extra,
  });
  const f = {
    hub,
    calls,
    target,
    thread,
    result,
    advance: ms => { now += ms; },
    submit: body => result(body, 'watching', { action: 'paste' }),
    status: identity => result(identity, 'watching', { action: 'none' }),
    async tick() {
      await hub.retryQueues();
      await Promise.all([...hub.queueRetryRuns]);
    },
    edit: operation => hub.withThread(thread.id, async () => {
      const saved = await hub.thread(thread.id);
      await operation(saved, saved.sessions[0]);
      await hub.save(saved);
    }),
    read: () => hub.thread(thread.id),
    async enqueue(text = 'payload') {
      await sessions.enqueue(hub, thread, target.name, text, 'user', false, { deliver: false });
    },
    proof(body, state, delivery_id = `proof-${calls.length}`, extra) {
      return {
        ...result(body, state, extra),
        type: 'message-start-verdict',
        delivery_id,
        session: target.name,
        thread_id: thread.id,
      };
    },
  };
  const machineCall = async (_machine, route, method, body) => {
    calls.push({ route, method, body: body && structuredClone(body) });
    if (route.endsWith('/capability')) return { version: 1, supported: true, session_instance: 'inst-1', pane_generation: 1 };
    if (route.includes('/status?')) return f.status(Object.fromEntries(new URL(route, 'http://machine.test').searchParams));
    if (route.endsWith('/v1/submit')) return f.submit(body);
    if (route.endsWith('/v1/ack')) return { ...body, acknowledged: true };
    throw new Error(`unexpected route ${route}`);
  };
  hub.call = machineCall;
  f.rebuild = async () => {
    const stateDir = hub.stateDir;
    await hub.close();
    hub = new Hub({ stateDir, now: () => now, queueRetryInterval: 600_000 });
    await hub.init(); hub.call = machineCall; f.hub = hub;
  };
  return f;
}

const watchedSubmits = f => f.calls.filter(item => item.route.endsWith('/v1/submit')).map(item => item.body);
const failedCards = thread => thread.cards.filter(item => item.reason === 'message_start_failed');
const promptStuckCards = thread => thread.cards.filter(item => item.reason === 'prompt_stuck');

test('T1: not_ready on initial attempt posts no card, sets no prompt_hold, keeps budgets, and delivers later', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'not_ready', no_keys: true, action: 'none' });
  await f.enqueue('first message');
  await f.tick();

  let saved = await f.read();
  assert.equal(failedCards(saved).length, 0);
  assert.equal(promptStuckCards(saved).length, 0);
  assert.equal(saved.sessions[0].prompt_hold, undefined);
  assert.equal(saved.sessions[0].retain_queue, undefined);
  assert.equal(saved.sessions[0].queue.length, 1);
  assert.equal(saved.sessions[0]._message_start, undefined);

  f.submit = body => f.result(body, 'started', { action: 'paste' });
  await f.tick();
  saved = await f.read();
  assert.equal(saved.sessions[0].queue.length, 0);
  assert.equal(saved.sent.length, 1);
  assert.equal(saved.sent[0].text, 'first message');
});

test('T2: post-paste not_ready keeps custody and retries Enter after the interval', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', pasted: true });
  await f.enqueue('msg'); await f.tick();
  f.status = id => f.result(id, 'blocked', { reason: 'paste_pending', pasted: true });
  f.submit = body => f.result(body, 'blocked', { reason: 'not_ready', no_keys: true, pasted: false });
  await f.tick();
  const [, first] = watchedSubmits(f);
  assert.deepEqual(first.allow, { enter_only: true, paste: false });
  f.status = id => f.result(id, 'blocked', { reason: 'not_ready', no_keys: true, pasted: false });
  await f.tick(); assert.equal(watchedSubmits(f).length, 2);
  assert.equal((await f.read()).sessions[0]._message_start.settled, false);
  f.advance(5000); f.submit = body => f.result(body, 'started', { action: 'enter_only', pasted: false });
  await f.tick();
  assert.deepEqual(watchedSubmits(f)[2].allow, { enter_only: true, paste: false });
  assert.equal((await f.read()).sent.length, 1);
});

test('T3: paste_unconfirmed triggers Enter only', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', pasted: true });
  await f.enqueue('msg'); await f.tick();
  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', pasted: true });
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', action: 'enter_only', pasted: false });
  await f.tick();
  assert.deepEqual(watchedSubmits(f)[1].allow, { enter_only: true, paste: false });
  assert.equal((await f.read()).sessions[0]._message_start.automatic_used, false);
});

test('T4: repeated retained drafts keep retrying Enter without a card', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', pasted: body.kind === 'initial' });
  f.status = id => f.result(id, 'blocked', { reason: 'paste_pending', pasted: false });
  await f.enqueue('msg'); await f.tick(); await f.tick();
  for (let i = 0; i < 3; i++) { f.advance(5000); await f.tick(); }
  const submits = watchedSubmits(f);
  assert.equal(submits.length, 5);
  for (const attempt of submits.slice(1)) assert.deepEqual(attempt.allow, { enter_only: true, paste: false });
  assert.equal(failedCards(await f.read()).length, 0);
});

test('T5: enter_only retry is not sent within 5 s of the previous one', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'enter_only' });
  await f.tick();
  assert.equal(watchedSubmits(f).length, 2);

  f.advance(4999);
  await f.tick();
  assert.equal(watchedSubmits(f).length, 2);
  assert.equal(failedCards(await f.read()).length, 0);

  f.advance(1);
  await f.tick();
  assert.equal(watchedSubmits(f).length, 3);
});

test('T6: unstarted triggers automatic retry and paste action sets automatic_used', async t => {
  const f = await scriptedFixture(t);
  await f.enqueue('msg');
  await f.tick();
  const [initial] = watchedSubmits(f);
  f.status = id => f.result(id, 'unstarted', { action: 'none' });
  await f.hub.event(f.proof(initial, 'unstarted', 'neg-1', { action: 'none' }), 'hub');

  f.submit = body => f.result(body, 'watching', { action: 'paste' });
  await f.tick();
  const [, auto1] = watchedSubmits(f);
  assert.equal(auto1.kind, 'automatic');
  const saved = await f.read();
  assert.equal(saved.sessions[0]._message_start.automatic_used, true);
});

test('T7: held_takeover posts no card; started from status scan settles once; second started does not duplicate', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'held_takeover', no_keys: false, action: 'none', pasted: true });
  await f.enqueue('held msg');
  await f.enqueue('second msg');
  await f.tick();

  let saved = await f.read();
  assert.equal(failedCards(saved).length, 0);
  assert.equal(saved.sessions[0].retain_queue, true);
  assert.equal(watchedSubmits(f).length, 1);

  const [initial] = watchedSubmits(f);
  f.status = id => f.result(id, 'started', { action: 'none' });
  await f.tick();
  // Second started event must not deliver twice
  await f.hub.event(f.proof(initial, 'started', 'dup-proof', { action: 'none' }), 'hub');
  // Turn ends, releasing the second queued message
  f.submit = body => f.result(body, 'started', { action: 'paste' });
  await f.hub.event({ type: 'turn-ended', session: f.target.name, thread_id: f.thread.id, delivery_id: 'end-1' }, 'hub');
  await f.tick();

  saved = await f.read();
  assert.equal(saved.sent.filter(s => s.text === 'held msg').length, 1);
  assert.equal(saved.sent.filter(s => s.text === 'second msg').length, 1);
  assert.equal(saved.sessions[0].queue.length, 0);
});

test('T8: takeover ended retries automatically without a card', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'takeover_ended', pasted: true });
  f.status = id => f.result(id, 'blocked', { reason: 'takeover_ended', pasted: true });
  await f.enqueue('msg'); await f.tick();
  f.submit = body => f.result(body, 'started', { action: 'enter_only', pasted: false });
  await f.tick();
  assert.deepEqual(watchedSubmits(f)[1].allow, { enter_only: true, paste: false });
  const saved = await f.read();
  assert.equal(failedCards(saved).length, 0); assert.equal(saved.sent.length, 1);
});

test('T9: typed retries automatically with Enter only and no card', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'typed', pasted: true });
  f.status = id => f.result(id, 'blocked', { reason: 'typed', pasted: true });
  await f.enqueue('msg'); await f.tick();
  f.submit = body => f.result(body, 'blocked', { reason: 'typed', pasted: false });
  await f.tick();
  assert.deepEqual(watchedSubmits(f)[1].allow, { enter_only: true, paste: false });
  const saved = await f.read();
  assert.equal(failedCards(saved).length, 0); assert.equal(saved.sessions[0].retain_queue, true);
});

test('T10: provider_queued alerts only after 10 min', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'unavailable', { reason: 'provider_queued', no_keys: true, action: 'none' });
  f.status = id => f.result(id, 'unavailable', { reason: 'provider_queued', no_keys: true, action: 'none' });
  await f.enqueue('msg');
  await f.tick();

  f.advance(9 * 60 * 1000);
  await f.tick();
  assert.equal(failedCards(await f.read()).length, 0);

  f.advance(60 * 1000);
  await f.tick();
  const saved = await f.read();
  assert.equal(failedCards(saved).length, 0);
  assert.equal(saved.sessions[0]._stall.reason, 'queue');
});

test('T11: FIFO delivers three queued messages in order when first recovers via enter_only', async t => {
  const f = await scriptedFixture(t);
  await f.enqueue('msg-1');
  await f.enqueue('msg-2');
  await f.enqueue('msg-3');

  let firstAttempt = true;
  f.submit = body => {
    if (body.text === 'msg-1' && firstAttempt) {
      firstAttempt = false;
      return f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
    }
    if (body.text === 'msg-1' && body.kind === 'automatic') {
      return f.result(body, 'started', { action: 'enter_only' });
    }
    return f.result(body, 'started', { action: 'paste' });
  };
  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });

  await f.tick();
  await f.tick();
  await f.hub.event({ type: 'turn-ended', session: f.target.name, thread_id: f.thread.id, delivery_id: 'fifo-end-1' }, 'hub');
  await f.tick();
  await f.hub.event({ type: 'turn-ended', session: f.target.name, thread_id: f.thread.id, delivery_id: 'fifo-end-2' }, 'hub');
  await f.tick();
  await f.tick();

  const saved = await f.read();
  assert.deepEqual(saved.sent.map(s => s.text), ['msg-1', 'msg-2', 'msg-3']);
  assert.equal(saved.sessions[0].queue.length, 0);
});

test('E: unsafe screen reports a queue stall after sixty seconds without a card', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'screen_unsafe', pasted: true });
  f.status = id => f.result(id, 'blocked', { reason: 'screen_unsafe', pasted: false });
  await f.enqueue('msg'); await f.tick(); f.advance(59_000); await f.tick();
  assert.equal((await f.read()).sessions[0]._stall, undefined);
  f.advance(1000); await f.tick();
  const saved = await f.read();
  assert.equal(failedCards(saved).length, 0); assert.equal(saved.sessions[0]._stall.reason, 'queue');
  assert.equal(saved.sessions[0]._stall.detail.delivery, 'may_have_been_received');
});

test('F: unstarted can re-paste once and keeps retrying without a budget', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'unstarted', { action: body.kind === 'automatic' ? 'paste' : 'none', pasted: body.kind === 'automatic' });
  f.status = id => f.result(id, 'unstarted', { action: 'none', pasted: false });
  await f.enqueue('msg');
  for (let i = 0; i < 5; i++) { await f.tick(); f.advance(5000); }
  const submits = watchedSubmits(f);
  assert.ok(submits.length >= 4);
  assert.equal(submits[1].allow.paste, true);
  for (const attempt of submits.slice(2)) assert.equal(attempt.allow.paste, false);
  assert.equal(failedCards(await f.read()).length, 0);
});

test('a retry goes to the terminal the helper has now', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', pasted: true });
  f.status = id => f.result(id, 'blocked', { reason: 'paste_pending', pasted: true });
  await f.enqueue('msg'); await f.tick();
  const [first] = watchedSubmits(f);
  await f.edit((_thread, target) => { target.pane_generation = first.pane_generation + 1; });
  await f.tick();
  assert.equal(watchedSubmits(f)[1].pane_generation, first.pane_generation + 1);
});

test('G: a saved retired card does not authorize a user attempt', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'typed', pasted: true });
  f.status = id => f.result(id, 'blocked', { reason: 'typed', pasted: true });
  await f.enqueue('msg'); await f.tick();
  await f.edit((_thread, target) => { target._message_start.alert = { card_id: 'old' }; target._message_start.automatic_attempts = 99; });
  f.submit = body => f.result(body, 'started', { action: 'enter_only', pasted: false });
  await f.tick();
  assert.equal(watchedSubmits(f)[1].kind, 'automatic');
  assert.equal((await f.read()).sent.length, 1);
});

test('H: enter_only cooldown is measured from dispatched_at, not verdict receipt', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  // Dispatch auto 1 at t0; verdict arrives 4s later (t0 + 4000)
  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f.submit = body => {
    f.advance(4000);
    return f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'enter_only' });
  };
  await f.tick();
  assert.equal(watchedSubmits(f).length, 2);

  // At t0 + 4999 (999ms after verdict, 4999ms after dispatch): still in cooldown
  f.advance(999);
  await f.tick();
  assert.equal(watchedSubmits(f).length, 2);

  // At t0 + 5000 (1000ms after verdict, 5000ms after dispatch): cooldown elapsed -> auto 2 sent
  f.advance(1);
  f.submit = body => f.result(body, 'started', { action: 'enter_only' });
  await f.tick();
  assert.equal(watchedSubmits(f).length, 3);
});

test('I: provider_queued 10-minute bound is measured from first verdict and not reset by other verdicts', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'unavailable', { reason: 'provider_queued', no_keys: true, action: 'none' });
  f.status = id => f.result(id, 'unavailable', { reason: 'provider_queued', no_keys: true, action: 'none' });
  await f.enqueue('msg');
  await f.tick(); // t0: first provider_queued

  // 5 min later: another unavailable reason does not reset provider_queued_at
  f.advance(5 * 60 * 1000);
  f.status = id => f.result(id, 'unavailable', { reason: 'temporary', no_keys: true, action: 'none' });
  await f.tick();
  assert.equal((await f.read()).sessions[0]._stall.reason, 'queue');

  // Use a fresh chain where another unavailable reason arrives via event before 10 min
  const f2 = await scriptedFixture(t);
  f2.submit = body => f2.result(body, 'unavailable', { reason: 'provider_queued', no_keys: true, action: 'none' });
  f2.status = id => f2.result(id, 'unavailable', { reason: 'provider_queued', no_keys: true, action: 'none' });
  await f2.enqueue('msg2');
  await f2.tick(); // t0: first provider_queued
  const [init2] = watchedSubmits(f2);

  f2.advance(5 * 60 * 1000);
  await f2.hub.event(f2.proof(init2, 'unavailable', 'unavail-other', { reason: 'temporary', no_keys: true, action: 'none' }), 'hub');

  // 10 min after first provider_queued: provider_queued again -> alerts immediately
  f2.advance(5 * 60 * 1000);
  await f2.tick();
  assert.equal((await f2.read()).sessions[0]._stall.reason, 'queue');
});

test('K: stalled queue is updated to draft on a later foreign-text verdict', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', pasted: true });
  f.status = id => f.result(id, 'blocked', { reason: 'paste_pending', pasted: false });
  await f.enqueue('msg'); await f.tick();
  f.advance(60_000); await f.tick();
  const current = watchedSubmits(f).at(-1);
  await f.hub.event(f.proof(current, 'blocked', 'foreign', { reason: 'foreign_text', pasted: false }), 'hub');
  const saved = await f.read();
  assert.equal(failedCards(saved).length, 0); assert.equal(saved.sessions[0]._stall.reason, 'draft');
});

test('L: initial blocked draft_not_empty with no_keys sets prompt_hold (draft), reports one draft stall without a card, and leaves queued message untouched', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'draft_not_empty', no_keys: true, action: 'none' });
  await f.enqueue('msg');
  await f.tick();

  const saved = await f.read();
  const target = saved.sessions[0];
  assert.equal(target.prompt_hold?.reason, 'draft');
  assert.equal(target.queue.length, 1);
  assert.equal(target.queue[0].text, 'msg');
  assert.equal(promptStuckCards(saved).length, 0);
  await f.tick();
  const { _stall } = (await f.read()).sessions[0];
  assert.equal(_stall.reason, 'draft'); assert.equal(_stall.detail.delivery, 'not_sent');
  await f.tick();
  assert.equal((await f.read()).sessions[0]._stall.id, _stall.id);
});

test('retry timing survives rebuilding the hub from disk', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', pasted: body.kind === 'initial' });
  f.status = id => f.result(id, 'blocked', { reason: 'paste_pending', pasted: false });
  await f.enqueue('msg'); await f.tick(); await f.tick();
  f.advance(5000); await f.tick();
  assert.equal(watchedSubmits(f).length, 3);
  const before = (await f.read()).sessions[0]._message_start.enter_retry_started_at;
  await f.rebuild();
  f.advance(4999); await f.tick();
  assert.equal(watchedSubmits(f).length, 3);
  assert.equal((await f.read()).sessions[0]._message_start.enter_retry_started_at, before);
  f.advance(1); await f.tick();
  assert.equal(watchedSubmits(f).length, 4);
  assert.deepEqual(watchedSubmits(f)[3].allow, { enter_only: true, paste: false });
});

test('a dismissed old card and exhausted saved counters do not stop a recovered chain', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_pending', pasted: true });
  f.status = id => f.result(id, 'blocked', { reason: 'paste_pending', pasted: true });
  await f.enqueue('msg'); await f.tick();
  await f.edit((thread, target) => {
    const chain = target._message_start;
    Object.assign(chain, { alert: { card_id: 'old-card' }, authorization: null, consumed_cards: ['old-card'],
      automatic_attempts: 99, enter_only_count: 99 });
    thread.cards.push({ id: 'old-card', kind: 'needs', reason: 'message_start_failed', session: target.name,
      answered: true, resolved_by: 'user', resolved_note: 'Dismissed' });
  });
  await f.rebuild();
  f.submit = body => f.result(body, 'started', { action: 'enter_only', pasted: false });
  await f.tick();
  const saved = await f.read();
  assert.equal(watchedSubmits(f)[1].kind, 'automatic');
  assert.deepEqual(watchedSubmits(f)[1].allow, { enter_only: true, paste: false });
  assert.equal(saved.sent.filter(entry => entry.text === 'msg').length, 1);
});
