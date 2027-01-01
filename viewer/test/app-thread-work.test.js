'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { ThreadWork } = require('../app/thread-work.js');

test('quiet index seeds open stalls, live turns, ended leads, idle checks and retired cards', async () => {
  const work = new ThreadWork();
  const threads = [
    { id: 'stall', sessions: [{ name: 'w', role: 'worker', _stall: { id: 's' } }] },
    { id: 'turn', sessions: [{ name: 'w', role: 'worker', live: true, turn_ended: false }] },
    { id: 'ended', sessions: [{ name: 'lead', role: 'lead', live: false }] },
    { id: 'idle-check', sessions: [{ name: 'lead', role: 'lead', live: true, _idle_check_at: 'later' }] },
    { id: 'card', sessions: [], cards: [{ kind: 'needs', reason: 'takeover_ended', answered: false }] },
    { id: 'idle', sessions: [{ name: 'lead', role: 'lead', live: true, turn_ended: true }] },
    { id: 'archived', archived: true, sessions: [{ _stall: { id: 's' } }] },
  ];
  let loads = 0;
  const hub = { allThreads: async () => { loads++; return threads; } };
  assert.deepEqual((await work.candidateIds(hub, 'quiet_check')).sort(), ['card', 'ended', 'idle-check', 'stall', 'turn']);
  await work.candidateIds(hub, 'quiet_check');
  assert.equal(loads, 1);
});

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

test('each S2/S3 kind enters and leaves its bucket on apply and remove, and a throwing predicate counts the thread in', () => {
  const future = new Date(Date.now() + 3_600_000).toISOString();
  const done = { kind: 'done', id: 'd1', pr_url: 'https://github.com/o/r/pull/1', created_at: '2026-01-01T00:00:00Z' };
  const cases = {
    waiting_on_parent: [{ depends_on_parent: true, ready: false, parent: 'p1', sessions: [] }, { depends_on_parent: true, ready: true, parent: 'p1', sessions: [] }],
    limited_live: [{ sessions: [{ live: true, limited_until: future }] }, { sessions: [{ live: false, limited_until: future }] }],
    waiting_command: [{ cards: [{ kind: 'command', state: 'waiting' }] }, { cards: [{ kind: 'command', state: 'waiting', retracted_at: 'x' }] }],
    merge_watch: [{ cards: [done] }, { cards: [done], _completion_sweeps: { 'done:d1': { snapshot: { identity: 'done:d1', prs: [{ pr_url: done.pr_url }] } } } }],
    package_merge_watch: [{ package: { repository: 'github.com/o/r', items: [{ id: 'a', thread: 'm1' }] } }, { package: { repository: 'github.com/o/r', items: [{ id: 'a', thread: 'm1', merged_url: 'u' }] } }],
    package_reconcile: [{ package: { items: [], finished_at: 'x' } }, { package: { items: [] }, _package_reconcile: { pending: false } }],
    package_reconcile_pending: [{ _package_reconcile: { pending: true } }, { _package_reconcile: { pending: false } }],
    retry_waiting: [{ sessions: [{ name: 'l', live: true, status: 'waiting' }] }, { sessions: [{ name: 'l', live: true, status: 'idle' }] }],
    maybe_active: [{ asides: [{ status: 'open' }] }, { asides: [{ status: 'closed' }] }],
    project_lead_stop: [{ project_lead: true, stop_pending: true }, { project_lead: true }],
    has_live_session: [{ archived: true, sessions: [{ live: true }] }, { sessions: [{ live: false }] }],
    non_archived: [{}, { archived: true }],
    linear_create: [
      { project_lead: true, cards: [{ kind: 'linear_create', approved: { at: '2026-01-01T00:00:00Z' } }] },
      { project_lead: true, cards: [{ kind: 'linear_create', approved: { at: '2026-01-01T00:00:00Z' }, finished_at: '2026-01-01T00:01:00Z' }] },
    ],
  };
  for (const [kind, [inside, outside]] of Object.entries(cases)) {
    const work = new ThreadWork();
    const id = `t-${kind}`;
    work.apply({ id, archived: false, sessions: [], ...inside });
    assert.equal(work.has(kind, id), true, `${kind} enters`);
    work.apply({ id, archived: false, sessions: [], ...outside });
    assert.equal(work.has(kind, id), false, `${kind} leaves on apply`);
    work.apply({ id, archived: false, sessions: [], ...inside });
    work.remove(id);
    assert.equal(work.has(kind, id), false, `${kind} leaves on remove`);
  }
  // retry_waiting (b)-(e) and the other arms of the wider predicates.
  const work = new ThreadWork();
  const retry = {
    b: { _succession: { state: 'pending' } },
    c: { active_lead: 'l', sessions: [{ name: 'l', init_gate: { state: 'pending' } }] },
    c2: { _gated_restart: { phase: 'placement' } },
    d: { active_lead: 'l', sessions: [{ name: 'l', role: 'lead', live: true, queue: [{ text: 'q' }] }] },
    e: { sessions: [{ name: 'l', live: true, recovery: { attempt: 1 } }] },
  };
  for (const [arm, fields] of Object.entries(retry)) {
    work.apply({ id: `r-${arm}`, archived: false, sessions: [], ...fields });
    assert.equal(work.has('retry_waiting', `r-${arm}`), true, `retry_waiting (${arm})`);
  }
  work.apply({ id: 'turn-aside', archived: false, sessions: [], asides: [{ status: 'closed', turn: { id: 't' } }] });
  assert.equal(work.has('maybe_active', 'turn-aside'), true);
  work.apply({ id: 'pending-member', archived: true, package_of: 'c1', sessions: [], _package_reconcile: { pending: true } });
  assert.equal(work.has('package_reconcile', 'pending-member'), true);

  // A predicate that throws counts the thread in (sessions is not an array here).
  work.apply({ id: 'broken', archived: false, sessions: 'not-an-array', cards: 'nope', asides: 'nope' });
  for (const kind of ['limited_live', 'retry_waiting', 'maybe_active', 'has_live_session', 'waiting_command']) {
    assert.equal(work.has(kind, 'broken'), true, `${kind} throwing predicate counts in`);
  }
});
