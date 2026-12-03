'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate, resolvable, retractable } = require('../app/card');
const { addCard, resolveCard, retractCard, acceptCard } = require('../app/cards');
const { press } = require('../app/threads');
const { resolveThreadStatus } = require('../app/status');
const { quietReason } = require('../app/handoff');
const head = 'a'.repeat(40);
function fixture() {
  const thread = { id: 'thread', cards: [], pinned: {}, sessions: [{ name: 'lead', role: 'lead', live: true, queue: [] }] };
  const hub = { thread: async () => thread, updateThread: async (_, fn) => fn(thread), session: (_, name) => thread.sessions.find(s => s.name === name), save: async () => {} };
  const post = card => acceptCard(hub, { ...card, session: 'lead', thread_id: thread.id });
  return { thread, hub, post };
}
test('1 schema accepts exactly one valid head representation and lead role', () => {
  const valid = (card, role = 'lead') => validate('post_verify', card, role).ok;
  assert.ok(valid({ head })); assert.ok(valid({ commits: { repo: head } }));
  for (const card of [{}, { head, commits: {} }, { head, state: 'running' }, { head: head.toUpperCase() }, { commits: { repo: 'bad' } }]) assert.equal(valid(card), false);
  assert.equal(valid({ head }, 'worker'), false);
});
test('2 acceptance initializes running and refuses duplicate or wrong representation', async () => {
  const f = fixture(); await assert.rejects(f.post({ kind: 'post_verify', commits: { repo: head } }), { status: 422 });
  await f.post({ kind: 'post_verify', head }); assert.equal(f.thread.cards[0].state, 'running');
  await assert.rejects(f.post({ kind: 'post_verify', head }), { status: 422, message: 'post-verification is already running' });
});
test('5 and 6 resolve and retract settle cards', () => {
  const f = fixture(), c = addCard(f.thread, { kind: 'post_verify', head });
  assert.ok(resolvable(f.thread, c.id, 'lead').ok); resolveCard(c, 'lead', 'finished'); assert.equal(c.state, 'finished'); assert.equal(c.resolved_by, 'lead'); assert.equal(resolvable(f.thread, c.id, 'lead').reason, 'card is already answered'); assert.equal(retractable(f.thread, c.id).reason, 'card is already answered');
  const d = addCard(f.thread, { kind: 'post_verify', head }); retractCard(d, 'lead', 'withdrawn'); assert.ok(d.retracted_at); assert.equal(d.answered, true);
});
test('7 skip settles card without a live lead and cancels waiting sessions', async () => {
  const f = fixture(); f.thread.sessions[0].live = false; const c = addCard(f.thread, { kind: 'post_verify', head });
  f.thread.sessions.push({ role: 'verifier', status: 'waiting', live: true, post_verify_card: c.id, pending_start: {} });
  await assert.rejects(press(f.hub, f.thread.id, c.id, { action: 'bad' }), { status: 400 });
  const result = await press(f.hub, f.thread.id, c.id, { action: 'skip' }); assert.equal(result.queued, false); assert.equal(c.state, 'skipped'); assert.equal(c.answered_value, 'skip'); assert.equal(f.thread.sessions[1].status, 'stopped');
  await assert.rejects(press(f.hub, f.thread.id, c.id, { action: 'skip' }), { status: 422 });
});
test('9 and 11 active verification blocks handoff and reports working without hiding needs', () => {
  const f = fixture(); addCard(f.thread, { kind: 'post_verify', head });
  assert.equal(quietReason({}, f.thread), 'post-verification is still running');
  f.thread.cards.push({ kind: 'needs', system: true }); const status = resolveThreadStatus(f.thread); assert.equal(status.key, 'verifying'); assert.equal(status.working, true); assert.equal(status.needs_you, true);
});

test('3 active card blocks done before GitHub and inside acceptance', async () => {
  const { Hub } = require('../app/hub'); const { makeTemp } = require('../../test-support/run-dir');
  const path = require('node:path'); const dir = await makeTemp('post-verify-');
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init();
  const f = fixture(); f.thread.id = 'one'; addCard(f.thread, { kind: 'post_verify', head }); await hub.save(f.thread);
  const done = { kind: 'done', title: 'Done', can_do: ['Use'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1', head, thread_id: 'one', session: 'lead' };
  const gate = require('../app/pr-gate'); const original = gate.checkPr; let called = false; gate.checkPr = async () => { called = true; return { ok: true }; };
  try { await assert.rejects(hub.acceptCard(done), { status: 422, message: 'post-verification is still running; finish or skip it before posting done' }); assert.equal(called, false); await assert.rejects(f.post(done), { status: 422 }); }
  finally { gate.checkPr = original; }
});
test('4 CLI binding and settled waiting session are handled', async () => {
  const { sessionRequest: cli } = require('../app/wc'); const { startSession, sessionRequest } = require('../app/sessions');
  assert.equal(cli('start', ['--role', 'verifier', '--attempt', 'a', '--brief-file', __filename, '--post-verify', 'card']).body.post_verify, 'card');
  const f = fixture(); f.hub.threadBySession = async () => f.thread;
  await assert.rejects(sessionRequest(f.hub, { calling_session: 'lead', action: 'start', role: 'worker', post_verify: 'card' }), { status: 422, message: 'post_verify is only allowed for a lead-started verifier' });
  await assert.rejects(startSession(f.hub, f.thread, { role: 'verifier', post_verify: 'card' }), { status: 422, message: 'that post-verification card is no longer running' });
  const waiting = { status: 'waiting', live: true, pending_start: {} }; await startSession(f.hub, f.thread, { role: 'verifier', post_verify: 'card', _waiting: waiting }); assert.equal(waiting.status, 'stopped'); assert.equal(waiting.pending_start, undefined);
});
test('7 cancellation retries pending and clears unanswered on confirmed stop', async () => {
  const { cancelPostVerifySessions } = require('../app/sessions'); const f = fixture(); let pending = true;
  f.hub.withThread = async (_, fn) => fn(); f.hub.call = async () => pending ? { pending: true } : { ok: true };
  const target = { name: 'verify', role: 'verifier', live: true, status: 'ready', queue: [], post_verify_card: 'card', post_verify_cancel_pending: true, unanswered_start: {} }; f.thread.sessions.push(target);
  await cancelPostVerifySessions(f.hub, f.thread.id, 'card'); assert.equal(target.post_verify_cancel_pending, true);
  pending = false; await cancelPostVerifySessions(f.hub, f.thread.id, 'card'); assert.equal(target.status, 'stopped'); assert.equal(target.post_verify_cancel_pending, undefined); assert.equal(target.unanswered_start, undefined);
});
test('8 archived post verification returns archived before withdrawn', async () => {
  const f = fixture(); const c = addCard(f.thread, { kind: 'post_verify', head }); retractCard(c, 'app', 'Thread archived'); f.thread.archived = true;
  await assert.rejects(press(f.hub, f.thread.id, c.id, { action: 'skip' }), { status: 409, message: 'thread is archived' });
});

test('2 multi-repository card requires exactly the member aliases', async () => {
  const f = fixture(); f.thread.multi_repo = { primary: 'a', repos: [{ alias: 'a' }, { alias: 'b' }] };
  await assert.rejects(f.post({ kind: 'post_verify', head }), { status: 422, message: 'post_verify head is only supported on single-repo threads' });
  for (const commits of [{ a: head }, { a: head, b: head, c: head }]) await assert.rejects(f.post({ kind: 'post_verify', commits }), { status: 422, message: 'post_verify commits must name every repository in the thread' });
  await f.post({ kind: 'post_verify', commits: { a: head, b: head } }); assert.equal(f.thread.cards[0].state, 'running');
});
test('5 and 7 done records settled verification for matching single and multi-repo heads', async () => {
  for (const multi of [false, true]) for (const state of ['finished', 'skipped']) {
    const f = fixture(); if (multi) f.thread.multi_repo = { primary: 'a', repos: [{ alias: 'a' }, { alias: 'b' }] };
    const pv = addCard(f.thread, { kind: 'post_verify', ...(multi ? { commits: { a: head, b: head } } : { head }) }); Object.assign(pv, { state, answered: true });
    const pr = { pr_url: 'https://github.com/o/r/pull/1', head };
    await f.post({ kind: 'done', title: 'Done', can_do: ['Use'], left_as_is: [], ...(multi ? { prs: [{ repo: 'a', ...pr }] } : pr) });
    const done = f.thread.cards.at(-1); assert.equal(done.post_verify_card, pv.id); assert.equal(done.post_verify_state, state);
  }
});

test('10 skip and resolve serialize so only one settles the card', async () => {
  const { Hub } = require('../app/hub'); const { makeTemp } = require('../../test-support/run-dir'); const path = require('node:path');
  for (const skipFirst of [true, false]) {
    const dir = await makeTemp('post-verify-race-'); const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init();
    const f = fixture(); f.thread.id = 'race'; f.thread.sessions[0].live = false; const card = addCard(f.thread, { kind: 'post_verify', head }); await hub.save(f.thread);
    const skip = () => hub.press('race', card.id, { action: 'skip' }, 'user');
    const resolve = () => hub.acceptCard({ thread_id: 'race', session: 'lead', kind: 'resolve', card: card.id, note: 'finished' });
    const [winner, loser] = await Promise.allSettled(skipFirst ? [skip(), resolve()] : [resolve(), skip()]);
    assert.equal(winner.status, 'fulfilled'); assert.equal(loser.status, 'rejected'); assert.equal(loser.reason.status, 422); assert.equal(loser.reason.message, 'card is already answered');
  }
});
