'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { validate, resolvable, retractable } = require('../app/card');
const { addCard, resolveCard, retractCard, acceptCard } = require('../app/cards');
const { press } = require('../app/threads');
const { resolveThreadStatus } = require('../app/status');
const { quietReason } = require('../app/handoff');
const head = 'a'.repeat(40);
function verifierIdentity(name) {
  return { name, session_instance: `${name}-instance`, pane_generation: 1 };
}

function stoppedVerifier(thread, identity) {
  return [{ ...identity, thread_id: thread.id, managed: true, running: false }];
}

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
  try { await assert.rejects(hub.acceptCard(done), { status: 422, message: 'post-verification is still running; finish or skip it before posting done' }); assert.equal(called, false); await assert.rejects(f.post(done), { status: 422 });
    // An earlier round's card, still marked running, does not hold back this round's Done.
    const later = await hub.thread('one'); addCard(later, { kind: 'round', n: 2, title: 'Next', work: 'plan' }, { system: true });
    later.round = { n: 2, card: later.cards.at(-1).id, started_at: later.cards.at(-1).at, title: 'Next', work: 'plan' }; await hub.save(later);
    await hub.acceptCard(done).catch(error => assert.doesNotMatch(error.message, /post-verification/)); assert.equal(called, true); }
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
  const identity = verifierIdentity('verify');
  f.hub.withThread = async (_, fn) => fn();
  f.hub.call = async (_, route, method) => {
    if (method === 'DELETE') return pending ? { pending: true } : { ok: true };
    assert.equal(route, '/v1/sessions');
    assert.equal(pending, false);
    return stoppedVerifier(f.thread, identity);
  };
  const target = { ...identity, role: 'verifier', live: true, status: 'ready', queue: [], post_verify_card: 'card', post_verify_cancel_pending: true, unanswered_start: {} }; f.thread.sessions.push(target);
  await cancelPostVerifySessions(f.hub, f.thread.id, 'card'); assert.equal(target.post_verify_cancel_pending, true);
  assert.equal(target.live, true);
  assert.deepEqual(target.unanswered_start, {});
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

test('integration 1: verifier startup and session list bind only a running card', async () => {
  const { setup, close, thread, card, machinePost } = require('./helpers/app');
  const c = await setup();
  try {
    const made = await thread(c), lead = made.sessions[0].name;
    const request = body => machinePost(c, '/machine/session', { calling_session: lead, ...body });
    assert.equal((await request({ action: 'list' })).body.post_verify, null);
    const posted = await card(c, made.id, lead, { kind: 'post_verify', head });
    assert.equal(posted.status, 202); const id = posted.body.id;
    const started = await request({ action: 'start', role: 'verifier', attempt_id: 'bound', brief: 'Verify', post_verify: id });
    assert.equal(started.status, 200); assert.equal(started.body.session.post_verify_card, id);
    let listed = (await request({ action: 'list' })).body;
    assert.equal(listed.post_verify.id, id); assert.equal(listed.post_verify.state, 'running'); assert.equal(listed.post_verify.head, head);
    assert.equal(listed.sessions.find(s => s.name === started.body.session.name).post_verify_card, id);
    const denied = await request({ action: 'start', role: 'worker', attempt_id: 'bad', post_verify: id });
    assert.equal(denied.status, 422); assert.equal(denied.body.detail, 'post_verify is only allowed for a lead-started verifier');
    const sub = await request({ action: 'start', role: 'sub-lead', attempt_id: 'sub', brief: 'Lead' }); assert.equal(sub.status, 200);
    const deniedSub = await machinePost(c, '/machine/session', { calling_session: sub.body.session.name, action: 'start', role: 'verifier', attempt_id: 'bad-sub', post_verify: id });
    assert.equal(deniedSub.status, 422); assert.equal(deniedSub.body.detail, 'post_verify is only allowed for a lead-started verifier');
    await card(c, made.id, lead, { kind: 'resolve', card: id, note: 'finished' });
    for (const [state, mutate] of [
      ['finished', async () => {}],
      ['skipped', async () => { const p = await card(c, made.id, lead, { kind: 'post_verify', head }); const { api } = require('./helpers/app'); await api(c, `/threads/${made.id}/cards/${p.body.id}/press`, { method: 'POST', body: { action: 'skip' } }); return p.body.id; }],
      ['retracted', async () => { const p = await card(c, made.id, lead, { kind: 'post_verify', head }); await card(c, made.id, lead, { kind: 'retract', card: p.body.id, note: 'withdrawn' }); return p.body.id; }],
    ]) {
      const target = await mutate() || id;
      const refused = await request({ action: 'start', role: 'verifier', attempt_id: state, post_verify: target });
      assert.equal(refused.status, 422, state); assert.equal(refused.body.detail, 'that post-verification card is no longer running', state);
    }
    // Retract the remaining settled cards to exercise the no non-retracted card case.
    // A fresh thread has no card and was checked above; the list must ignore a retracted-only card too.
    const fresh = await thread(c), freshLead = fresh.sessions[0].name;
    const p = await card(c, fresh.id, freshLead, { kind: 'post_verify', head });
    await card(c, fresh.id, freshLead, { kind: 'retract', card: p.body.id, note: 'withdrawn' });
    listed = (await machinePost(c, '/machine/session', { calling_session: freshLead, action: 'list' })).body;
    assert.equal(listed.post_verify, null);
  } finally { await close(c); }
});

async function integrationHub() {
  const { Hub } = require('../app/hub'), { makeTemp } = require('../../test-support/run-dir'), path = require('node:path');
  const dir = await makeTemp('post-verify-integration-');
  const hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' }); await hub.state.init();
  const thread = { id: 'integration', machine: 'hub', project: '/tmp/project', branch: 'wc/integration', default_branch: 'main', sessions: [{ name: 'lead', role: 'lead', live: true, ready: true, turn_ended: true, queue: [], style_version: 999 }], cards: [], pinned: {}, queues: {}, asides: [] };
  return { hub, thread };
}
async function until(check) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) { if (await check()) return; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.fail('timed out waiting for background work');
}

test('integration 2: skip returns before DELETE, delivers and stops only its verifier', async () => {
  const { hub, thread } = await integrationHub(); const pv = addCard(thread, { kind: 'post_verify', head });
  const identity = verifierIdentity('bound');
  thread.sessions.push({ ...identity, role: 'verifier', live: true, status: 'ready', post_verify_card: pv.id, queue: [] }, { name: 'other', role: 'verifier', live: true, status: 'ready', queue: [] }); await hub.save(thread);
  let release; const gate = new Promise(resolve => { release = resolve; }); const calls = []; let completed = false;
  hub.call = async (_, url, method, body) => {
    calls.push({ url, method, body });
    if (method === 'DELETE') { await gate; completed = true; }
    if (url === '/v1/sessions') {
      assert.equal(completed, true);
      return stoppedVerifier(thread, identity);
    }
    return { ok: true };
  };
  try {
    const result = await hub.press(thread.id, pv.id, { action: 'skip' }, 'user');
    assert.deepEqual(result, { queued: true, text: 'skipped post-verification' }); assert.equal(completed, false);
    await until(() => calls.some(c => c.method === 'DELETE'));
    assert.equal(completed, false); assert.deepEqual(calls.filter(c => c.method === 'DELETE').map(c => c.url), ['/v1/sessions/bound']);
    assert.equal(calls.find(c => c.url === '/v1/sessions/lead/submit').body.text, `[card ${pv.id}] skipped post-verification`);
    release(); await until(async () => !(await hub.thread(thread.id)).sessions.find(s => s.name === 'bound').live);
    const saved = await hub.thread(thread.id); assert.equal(saved.sessions.find(s => s.name === 'other').live, true);
  } finally { release(); }
});

test('integration 2: pollDead retries a thrown cancellation and clears start intent', async () => {
  const { hub, thread } = await integrationHub(); const pv = addCard(thread, { kind: 'post_verify', head });
  thread.sessions[0].live = false;
  const identity = verifierIdentity('bound');
  thread.sessions.push({ ...identity, role: 'verifier', live: true, status: 'ready', post_verify_card: pv.id, unanswered_start: {}, queue: [] }); await hub.save(thread);
  let attempts = 0;
  hub.call = async (_, url, method) => {
    if (method === 'DELETE') {
      attempts++;
      if (attempts === 1) throw new Error('machine unavailable');
      return { ok: true };
    }
    assert.equal(url, '/v1/sessions');
    return attempts < 2 ? [{ ...identity, thread_id: thread.id, managed: true, running: true }]
      : stoppedVerifier(thread, identity);
  };
  await hub.press(thread.id, pv.id, { action: 'skip' }, 'user'); await until(() => attempts === 1);
  await until(async () => (await hub.thread(thread.id)).sessions.find(s => s.name === 'bound').post_verify_cancel_pending === true);
  await require('../app/sessions').pollDead(hub);
  const target = (await hub.thread(thread.id)).sessions.find(s => s.name === 'bound');
  assert.equal(attempts, 2); assert.equal(target.live, false); assert.equal(target.post_verify_cancel_pending, undefined); assert.equal(target.unanswered_start, undefined);
});

test('integration 3: archive retracts a running card and rejects later skip', async () => {
  const { hub, thread } = await integrationHub(); const pv = addCard(thread, { kind: 'post_verify', head }); await hub.save(thread);
  hub.call = async () => ({ kept: [], uploads_removed: true });
  hub.prepareCall = async (...args) => () => hub.call(...args);
  await require('../app/threads').archive(hub, thread.id);
  const saved = await hub.thread(thread.id), card = saved.cards.find(c => c.id === pv.id);
  assert.equal(saved.archived, true); assert.ok(card.retracted_at); assert.equal(card.retracted_by, 'app'); assert.equal(card.retracted_note, 'Thread archived'); assert.equal(card.answered, true);
  await assert.rejects(hub.press(thread.id, pv.id, { action: 'skip' }, 'user'), { status: 409, message: 'thread is archived' });
});

test('integration 4: accepted done after skipped post-verification does not auto-merge without check', async () => {
  const { hub, thread } = await integrationHub(); const pv = addCard(thread, { kind: 'post_verify', head }); Object.assign(pv, { state: 'skipped', answered: true }); thread.auto_merge = true; await hub.save(thread);
  await require('../app/settings').update(hub, s => { s.auto_merge = 'on'; });
  const gate = require('../app/pr-gate'), merge = require('../app/auto-merge'); const original = gate.checkPr; let checks = 0;
  gate.checkPr = async () => { checks++; return { ok: true }; };
  const fs = require('node:fs/promises'), path = require('node:path'), { makeTemp } = require('../../test-support/run-dir');
  const dir = await makeTemp('post-verify-gh-'), log = path.join(dir, 'calls'), old = process.env.PATH;
  await fs.writeFile(path.join(dir, 'gh'), `#!/bin/sh\nprintf 'called\\n' >> '${log}'\n`, { mode: 0o755 }); process.env.PATH = `${dir}:${old}`;
  try {
    await hub.acceptCard({ thread_id: thread.id, session: 'lead', kind: 'done', title: 'Done', can_do: ['Use'], left_as_is: [], pr_url: 'https://github.com/o/r/pull/1', head, verified: true });
    await merge.settled(); const saved = await hub.thread(thread.id), done = saved.cards.find(c => c.kind === 'done');
    assert.equal(checks, 1); assert.equal(done.verified, true); assert.equal(done.post_verify_state, 'skipped'); assert.equal(done.post_verify_card, pv.id);
    assert.equal(saved.cards.some(c => c.kind === 'check' || c.auto_merge), false); assert.equal(saved.auto_merge_attempts, undefined); assert.equal(await fs.readFile(log, 'utf8').catch(() => ''), '');
  } finally { gate.checkPr = original; process.env.PATH = old; await merge.settled(); }
});
