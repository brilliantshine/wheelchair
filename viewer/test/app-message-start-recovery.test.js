'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { makeTemp } = require('../../test-support/run-dir');
const { Hub } = require('../app/hub');
const { emptyThread } = require('../app/threads');
const { resolveCard } = require('../app/cards');
const sessions = require('../app/sessions');

async function scriptedFixture(t) {
  let now = 1_700_000_000_000;
  const hub = new Hub({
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
  hub.call = async (_machine, route, method, body) => {
    calls.push({ route, method, body: body && structuredClone(body) });
    if (route.endsWith('/capability')) return { version: 1, supported: true, session_instance: 'inst-1', pane_generation: 1 };
    if (route.includes('/status?')) return f.status(Object.fromEntries(new URL(route, 'http://machine.test').searchParams));
    if (route.endsWith('/v1/submit')) return f.submit(body);
    if (route.endsWith('/v1/ack')) return { ...body, acknowledged: true };
    throw new Error(`unexpected route ${route}`);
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

test('T2: not_ready on automatic attempt consumes no budget and next tick mints same allow', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  f.submit = body => f.result(body, 'blocked', { reason: 'not_ready', no_keys: true, action: 'none' });
  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  await f.tick();
  const [, auto1] = watchedSubmits(f);
  assert.equal(auto1.kind, 'automatic');
  assert.deepEqual(auto1.allow, { enter_only: true, paste: true });

  f.status = id => f.result(id, 'blocked', { reason: 'not_ready', no_keys: true, action: 'none' });
  await f.tick();
  let saved = await f.read();
  assert.equal(saved.sessions[0]._message_start.enter_only_count, 0);
  assert.equal(saved.sessions[0]._message_start.automatic_used, false);
  assert.equal(saved.sessions[0]._message_start.automatic_attempts, 0);
  assert.equal(saved.sessions[0]._message_start.last_enter_only_at, null);

  f.submit = body => f.result(body, 'started', { action: 'enter_only' });
  await f.tick();
  const submits = watchedSubmits(f);
  assert.equal(submits.length, 4);
  assert.equal(submits[3].kind, 'automatic');
  assert.deepEqual(submits[3].allow, { enter_only: true, paste: true });
  saved = await f.read();
  assert.equal(saved.sessions[0].queue.length, 0);
  assert.equal(failedCards(saved).length, 0);
});

test('T3: paste_unconfirmed triggers automatic attempt with both allows and enter_only counts one', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'enter_only' });
  await f.tick();

  const [, auto1] = watchedSubmits(f);
  assert.equal(auto1.kind, 'automatic');
  assert.deepEqual(auto1.allow, { enter_only: true, paste: true });
  const saved = await f.read();
  assert.equal(saved.sessions[0]._message_start.enter_only_count, 1);
  assert.equal(saved.sessions[0]._message_start.automatic_used, false);
});

test('T4: two enter_only actions exhaust enter_only; third need with paste also used raises stuck alert', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  // 1st enter_only
  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'enter_only' });
  await f.tick();
  // 2nd enter_only after 5 s
  f.advance(5000);
  await f.tick();
  // Next automatic attempt must have enter_only: false, paste: true
  f.advance(5000);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.tick();

  const submits = watchedSubmits(f);
  assert.equal(submits.length, 4);
  assert.deepEqual(submits[1].allow, { enter_only: true, paste: true });
  assert.deepEqual(submits[2].allow, { enter_only: true, paste: true });
  assert.deepEqual(submits[3].allow, { enter_only: false, paste: true });

  const saved = await f.read();
  assert.equal(saved.sessions[0]._message_start.enter_only_count, 2);
  assert.equal(saved.sessions[0]._message_start.automatic_used, true);
  assert.equal(failedCards(saved).length, 1);
  assert.equal(failedCards(saved)[0].answered, false);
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
  f.submit = body => f.result(body, 'blocked', { reason: 'held_takeover', no_keys: true, action: 'none' });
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

test('T8: takeover_ended raises alert naming terminal takeover', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'held_takeover', no_keys: true, action: 'none' });
  await f.enqueue('msg');
  await f.tick();

  f.status = id => f.result(id, 'blocked', { reason: 'takeover_ended', no_keys: true, action: 'none' });
  await f.tick();

  const saved = await f.read();
  const cards = failedCards(saved);
  assert.equal(cards.length, 1);
  assert.match(cards[0].body, /The message was held because the terminal was taken over, and it was not sent\./);
});

test('T9: continuity reason typed alerts; dismiss sends user attempt with both allows; refusal keeps alerting without duplicate open card', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'typed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  let saved = await f.read();
  assert.equal(failedCards(saved).length, 1);
  await f.edit(thread => {
    resolveCard(failedCards(thread)[0], 'user', 'Dismissed');
  });

  f.status = id => f.result(id, 'blocked', { reason: 'typed', no_keys: false, action: 'none' });
  f.submit = body => f.result(body, 'blocked', { reason: 'typed', no_keys: true, action: 'none' });
  await f.tick();

  const submits = watchedSubmits(f);
  assert.equal(submits.length, 2);
  assert.equal(submits[1].kind, 'user');
  assert.deepEqual(submits[1].allow, { enter_only: true, paste: true });

  saved = await f.read();
  const openCards = failedCards(saved).filter(c => !c.answered);
  assert.equal(openCards.length, 1);
  assert.equal(saved.sessions[0].retain_queue, true);
  assert.equal(promptStuckCards(saved).length, 0);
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
  assert.equal(failedCards(await f.read()).length, 1);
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

test('E: screen_unsafe on automatic attempt raises stuck alert with wording depending on no_keys', async t => {
  const f1 = await scriptedFixture(t);
  f1.submit = body => f1.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f1.enqueue('msg-nokeys-true');
  await f1.tick();
  f1.status = id => f1.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f1.submit = body => f1.result(body, 'blocked', { reason: 'screen_unsafe', no_keys: true, action: 'none' });
  await f1.tick();
  const cards1 = failedCards(await f1.read());
  assert.equal(cards1.length, 1);
  assert.match(cards1[0].body, /nothing typed, screen unreadable/);

  const f2 = await scriptedFixture(t);
  f2.submit = body => f2.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f2.enqueue('msg-nokeys-false');
  await f2.tick();
  f2.status = id => f2.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f2.submit = body => f2.result(body, 'blocked', { reason: 'screen_unsafe', no_keys: false, action: 'paste' });
  await f2.tick();
  const cards2 = failedCards(await f2.read());
  assert.equal(cards2.length, 1);
  assert.match(cards2[0].body, /may have sent, checking/);
});

test('F: three automatic attempts with action none unstarted alert on third and send no fourth automatic attempt', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f.submit = body => f.result(body, 'unstarted', { action: 'none' });

  await f.tick(); // auto 1
  await f.tick(); // auto 2
  assert.equal(failedCards(await f.read()).length, 0);
  await f.tick(); // auto 3 -> caps at 3 automatic attempts and alerts
  assert.equal(failedCards(await f.read()).length, 1);

  f.advance(10_000);
  await f.tick(); // no fourth automatic attempt
  assert.equal(watchedSubmits(f).length, 4); // 1 initial + 3 automatic
  assert.equal((await f.read()).sessions[0]._message_start.automatic_attempts, 3);
});

test('G: user attempt enter_only action does not consume automatic enter_only_count', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'typed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  await f.edit(thread => { resolveCard(failedCards(thread)[0], 'user', 'Dismissed'); });
  f.status = id => f.result(id, 'blocked', { reason: 'typed', no_keys: false, action: 'none' });
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'enter_only' });
  await f.tick();

  const submits = watchedSubmits(f);
  assert.equal(submits.length, 2);
  assert.equal(submits[1].kind, 'user');
  const saved = await f.read();
  assert.equal(saved.sessions[0]._message_start.enter_only_count, 0);
  assert.equal(saved.sessions[0]._message_start.automatic_used, false);
  assert.equal(saved.sessions[0]._message_start.automatic_attempts, 0);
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
  assert.equal(failedCards(await f.read()).length, 1);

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
  assert.equal(failedCards(await f2.read()).length, 1);
});

test('K: message_start_failed wording for unstarted and screen_unsafe, and open alert body updates on more specific reason', async t => {
  const f = await scriptedFixture(t);
  f.submit = body => f.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f.enqueue('msg');
  await f.tick();

  f.status = id => f.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f.submit = body => f.result(body, 'unavailable', { reason: 'temporary', no_keys: true, action: 'none' });
  await f.tick();

  let saved = await f.read();
  assert.equal(failedCards(saved).length, 1);
  assert.match(failedCards(saved)[0].body, /could not confirm a start/);

  // Later more specific reason arrives for the same open alert -> updates existing card body, still one card
  const [, auto1] = watchedSubmits(f);
  await f.hub.event(f.proof(auto1, 'blocked', 'spec-1', { reason: 'screen_unsafe', no_keys: true, action: 'none' }), 'hub');
  saved = await f.read();
  assert.equal(failedCards(saved).length, 1);
  assert.match(failedCards(saved)[0].body, /nothing typed, screen unreadable/);

  // And unstarted wording on a fresh chain after automatic budget is exhausted
  const f2 = await scriptedFixture(t);
  f2.submit = body => f2.result(body, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'paste' });
  await f2.enqueue('msg2');
  await f2.tick();
  f2.status = id => f2.result(id, 'blocked', { reason: 'paste_unconfirmed', no_keys: false, action: 'none' });
  f2.submit = body => f2.result(body, 'unstarted', { no_keys: false, action: 'none' });
  await f2.tick(); // auto 1
  await f2.tick(); // auto 2
  await f2.tick(); // auto 3 -> alerts with unstarted wording
  saved = await f2.read();
  assert.equal(failedCards(saved).length, 1);
  assert.match(failedCards(saved)[0].body, /may have sent, checking/);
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
