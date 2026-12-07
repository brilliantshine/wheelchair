'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ThreadWork } = require('../app/thread-work.js');

test('ThreadWork indexes each scheduled work kind and respects archived boundaries', () => {
  const work = new ThreadWork();

  work.apply({
    id: 'active-aside',
    archived: false,
    asides: [{ status: 'open', pending: [{ kind: 'ask', text: 'hi' }], failed: null, turn: null }],
    pending_cancels: ['turn-1'],
  });
  assert.equal(work.has('aside_pump', 'active-aside'), true);
  assert.equal(work.has('aside_cancel', 'active-aside'), true);

  work.apply({
    id: 'archived-cancel',
    archived: true,
    handed_off: { at: '2026-01-01T00:00:00Z' },
    asides: [{ status: 'open', pending: [{ kind: 'ask', text: 'hi' }], failed: null, turn: null }],
    pending_cancels: ['turn-2'],
    private_secret_admissions: { a1: { state: 'waiting' } },
    sessions: [{ live: true, queue: [{ text: 'q' }], quiet_check_at: '2026-01-01T00:00:00Z' }],
  });
  assert.equal(work.has('aside_pump', 'archived-cancel'), false);
  assert.equal(work.has('aside_cancel', 'archived-cancel'), true);
  assert.equal(work.has('private_secret', 'archived-cancel'), false);
  assert.equal(work.has('queue_retry', 'archived-cancel'), false);
  assert.equal(work.has('quiet_check', 'archived-cancel'), false);

  work.apply({
    id: 'ps-unconfirmed',
    archived: false,
    private_secret_admissions: {
      a1: { state: 'unconfirmed', dispatch: { instance: 'inst-1', broker_deadline: 9999999999999 }, restarted_confirmed: false, recheck_count: 2 },
    },
  });
  assert.equal(work.has('private_secret', 'ps-unconfirmed'), true);

  work.apply({
    id: 'ps-unconfirmed',
    archived: false,
    private_secret_admissions: {
      a1: { state: 'supplied', dispatch: { instance: 'inst-1', broker_deadline: 9999999999999 }, restarted_confirmed: true, recheck_count: 2 },
    },
  });
  assert.equal(work.has('private_secret', 'ps-unconfirmed'), false);

  work.apply({
    id: 'queue-and-quiet',
    archived: false,
    sessions: [
      { name: 'w1', role: 'worker', live: true, started_by: 'lead', queue: [{ text: 'hello' }], quiet_check_at: '2026-01-01T00:00:00Z' },
    ],
    _live_restart: { attempt_id: 'r1', state: 'pending' },
  });
  assert.equal(work.has('queue_retry', 'queue-and-quiet'), true);
  assert.equal(work.has('quiet_check', 'queue-and-quiet'), true);
  assert.equal(work.has('live_restart', 'queue-and-quiet'), true);
  assert.equal(work.has('non_archived', 'queue-and-quiet'), true);
  assert.equal(work.has('non_archived', 'archived-cancel'), false);

  work.apply({
    id: 'archived-pv-cancel',
    archived: true,
    sessions: [{ name: 'v1', role: 'verifier', post_verify_cancel_pending: true, post_verify_card: 'c1' }],
  });
  assert.equal(work.has('post_verify_cancel', 'archived-pv-cancel'), true);
  assert.equal(work.has('non_archived', 'archived-pv-cancel'), false);

  work.remove('queue-and-quiet');
  assert.equal(work.has('queue_retry', 'queue-and-quiet'), false);
  assert.equal(work.has('quiet_check', 'queue-and-quiet'), false);
  assert.equal(work.has('live_restart', 'queue-and-quiet'), false);
  assert.equal(work.has('non_archived', 'queue-and-quiet'), false);
});

test('ThreadWork probe guards 404 pruning against concurrent writes without retaining idle metadata', () => {
  const work = new ThreadWork();
  const probe = work.beginProbe('race-id');
  assert.equal(work._probes.size, 1);
  work.apply({ id: 'race-id', archived: false, pending_cancels: ['c1'] });
  assert.equal(work.removeIfUntouched('race-id', probe), false);
  assert.equal(work.has('aside_cancel', 'race-id'), true);
  work.endProbe('race-id', probe);
  assert.equal(work._probes.size, 0);

  const untouchedProbe = work.beginProbe('race-id');
  assert.equal(work.removeIfUntouched('race-id', untouchedProbe), true);
  assert.equal(work.has('aside_cancel', 'race-id'), false);
  work.endProbe('race-id', untouchedProbe);
  assert.equal(work._probes.size, 0);
});

test('ThreadWork startup seeding does not regress writes or deletions committed during seed', async () => {
  const work = new ThreadWork();
  let releaseLoader;
  const loaderGate = new Promise((resolve) => { releaseLoader = resolve; });
  let loaderStarted;
  const startedPromise = new Promise((resolve) => { loaderStarted = resolve; });

  const seedPromise = work.seed(async () => {
    loaderStarted();
    await loaderGate;
    return [
      { id: 't-new-work', archived: false, asides: [] },
      { id: 't-cleared-work', archived: false, pending_cancels: ['c1'] },
      { id: 't-deleted', archived: false, pending_cancels: ['c2'] },
    ];
  });

  await startedPromise;
  // Simulate committed writes/deletes arriving while loader is still running.
  work.apply({ id: 't-new-work', archived: false, asides: [{ status: 'open', pending: [{ kind: 'ask', text: 'x' }], failed: null }] });
  work.apply({ id: 't-cleared-work', archived: false, pending_cancels: [] });
  work.remove('t-deleted');

  releaseLoader();
  await seedPromise;

  assert.equal(work.has('aside_pump', 't-new-work'), true);
  assert.equal(work.has('aside_cancel', 't-cleared-work'), false);
  assert.equal(work.has('aside_cancel', 't-deleted'), false);
});

test('ThreadWork.candidateIds seeds once lazily and avoids subsequent allThreads scans', async () => {
  const work = new ThreadWork();
  let scans = 0;
  const hub = {
    async allThreads() {
      scans++;
      return [{ id: 't1', archived: false, pending_cancels: ['c1'] }];
    },
  };
  assert.deepEqual(await work.candidateIds(hub, 'aside_cancel'), ['t1']);
  assert.deepEqual(await work.candidateIds(hub, 'aside_cancel'), ['t1']);
  assert.equal(scans, 1);
});

test('queue retry index retains only the exact running retried generation with an empty queue', () => {
  const work = new ThreadWork();
  const target = { live: true, turn_ended: false, queue: [], managed_turn_generation: 'g1', managed_turn_retry_generation: 'g1' };
  const thread = { id: 'retried-generation', sessions: [target] };
  work.apply(thread);
  assert.equal(work.has('queue_retry', thread.id), true);
  target.managed_turn_generation = 'g2';
  work.apply(thread);
  assert.equal(work.has('queue_retry', thread.id), false);
  target.managed_turn_generation = 'g1';
  target.turn_ended = true;
  work.apply(thread);
  assert.equal(work.has('queue_retry', thread.id), false);
});
