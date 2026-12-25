'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { makeTempSync } = require('../../test-support/run-dir.js');
const start = require('../app/round-start.js');
const { beforeRound2, finishedRound } = require('./helpers/finished-round.js');

const gate = require('../app/pr-gate.js');
// Every pull request is merged unless a test says otherwise.
test.beforeEach(t => { t.mock.method(gate, 'readPrView', async url => ({ state: 'MERGED', headRefOid: (url.includes('/other/') ? 'b' : 'a').repeat(40) })); });
const input = { id: 'decision', title: 'Second round', work: 'plan' };
function harness(t, reply) {
  let calls = 0;
  return { thread: async () => t, save: async () => {}, withThread: async (id, fn) => fn(),
    call: async (machine, route, method, body) => { if (route === '/v1/status') return { thread_rounds: 1 }; calls++; return reply ? reply(body) : finished(body); }, calls: () => calls };
}
function finished(b) { return { outcome: 'finished', receipt: { operation: b.operation, n: b.n, from: b.from, to: b.to, members: Object.entries(b.heads).map(([alias, tip]) => ({ alias, base: tip, tip, saved: null, left_over: [] })) } }; }
async function open(t, hub = harness(t), options = input) { await start.begin(hub, t, options); return hub; }
for (const options of [{}, { multiRepo: true }, { imported: true }, { targetPr: true }]) test(`finish fixture ${JSON.stringify(options)}`, async () => {
  const t = beforeRound2(options), expected = finishedRound(options), hub = harness(t);
  await start.begin(hub, t, input); const answer = await start.settle(hub, t.id);
  assert.equal(answer.outcome, 'finished');
  for (const key of ['slug', 'branch', 'target_pr', 'last_status', 'pinned', 'local_run_id']) assert.deepEqual(t[key], expected[key], key);
  for (const key of ['n', 'title', 'work', 'decision']) assert.equal(t.round[key], expected.round[key]);
  for (const key of ['n', 'title', 'slug', 'branch', 'done_card', 'prs', 'tips', 'target_pr', 'last_status', 'local_run_id', 'gallery_current']) assert.deepEqual(t.rounds[0][key], expected.rounds[0][key], key);
  assert.equal(t.gallery.current, expected.gallery.current);
  assert.equal(t.sessions[0].branch, expected.sessions[0].branch);
  assert.equal(t.cards.find(c => c.kind === 'check').retracted_by, 'round');
  assert.equal(t.cards.find(c => c.kind === 'merged').resolved_by, 'round');
});
test('begin is idempotent and conflicts with another decision', async () => {
  const t = beforeRound2(), hub = await open(t), saved = t._round_start;
  assert.strictEqual(await start.begin(hub, t, input), saved);
  await assert.rejects(start.begin(hub, t, { ...input, id: 'other' }), /a new round is starting/);
});
test('refusal clears pending; a later begin works', async () => {
  const t = beforeRound2(), hub = await open(t, harness(t, () => ({ outcome: 'refused', reason: 'busy' })));
  assert.deepEqual(await start.settle(hub, t.id), { outcome: 'refused', reason: 'busy' });
  assert.equal(start.pending(t), false); await open(t, hub); assert.equal(start.pending(t), true);
});
test('throw then retry finishes once', async () => {
  const t = beforeRound2(); let count = 0;
  const hub = await open(t, harness(t, b => { if (!count++) throw Error('offline'); return finished(b); }));
  assert.equal((await start.settle(hub, t.id)).outcome, 'incomplete');
  assert.equal((await start.settle(hub, t.id)).outcome, 'finished');
  assert.equal(t.cards.filter(c => c.kind === 'round').length, 1);
});
test('incomplete and wrong receipt keep the start', async () => {
  for (const reply of [() => ({ outcome: 'incomplete', reason: 'busy' }), b => { const r = finished(b); r.receipt.operation = 'other'; return r; }]) {
    const t = beforeRound2(), hub = await open(t, harness(t, reply));
    assert.equal((await start.settle(hub, t.id)).outcome, 'incomplete'); assert.equal(start.pending(t), true); assert.equal(t.round, undefined);
  }
});
test('concurrent settlements share one call', async () => {
  const t = beforeRound2(); let release; const gate = new Promise(r => { release = r; });
  const hub = await open(t, harness(t, async b => { await gate; return finished(b); }));
  const a = start.settle(hub, t.id), b = start.settle(hub, t.id); release();
  await Promise.all([a, b]); assert.equal(hub.calls(), 1); assert.equal(t.cards.filter(c => c.kind === 'round').length, 1);
});
test('broken checks and saved lists survive, started list is marked', async () => {
  const t = beforeRound2(); t.cards.push({ id: 'broken', kind: 'check', steps: [{ agent: 'broken' }] }, { id: 'open', kind: 'deferred', locked: true, saved: 'open' }, { id: 'used', kind: 'deferred', locked: true, saved: 'starting' });
  const hub = await open(t, harness(t), { ...input, list: 'used' }); await start.settle(hub, t.id);
  assert.equal(t.cards.find(c => c.id === 'broken').answered, undefined); assert.equal(t.cards.find(c => c.id === 'open').saved, 'open'); assert.equal(t.cards.find(c => c.id === 'used').saved, 'started');
});
test('only live lead bindings move and results survive later rounds', async () => {
  const t = beforeRound2(), old = t.branch; t.sessions[0].repos = { primary: { branch: old } }; t.sessions.push({ name: 'old-lead', role: 'lead', live: false, branch: old, repos: { primary: { branch: old } } });
  const hub = await open(t); await start.settle(hub, t.id);
  assert.equal(t.sessions[0].repos.primary.branch, t.branch); assert.equal(t.sessions.at(-1).branch, old); assert.equal(t.sessions.at(-1).repos.primary.branch, old);
  const saved = start.result(t, input.id); assert.equal(saved.n, 2);
  t.cards.push({ id: 'done-2', kind: 'done', title: 'Second', pr_url: 'https://github.com/example/repo/pull/3', head: 'a'.repeat(40), at: new Date().toISOString() });
  await start.begin(hub, t, { ...input, id: 'third', title: 'Third' }); await start.settle(hub, t.id);
  assert.deepEqual(start.result(t, input.id), saved); assert.equal(start.result(t, 'third').n, 3); assert.equal(start.result(t, 'missing'), null);
});
test('a new hub can settle a persisted start', async () => {
  const { Hub } = require('../app/hub.js');
  const dir = makeTempSync('round-start-'), stateDir = path.join(dir, 'state'), t = beforeRound2();
  const first = new Hub({ stateDir, codeVersion: '' }); await first.state.init();
  first.call = async () => ({ thread_rounds: 1 });
  await first.save(t); await first.withThread(t.id, async () => start.begin(first, await first.thread(t.id), input));
  await first.close();
  const restarted = new Hub({ stateDir, codeVersion: '' }); await restarted.state.init();
  restarted.call = async (machine, route, method, body) => finished(body);
  assert.equal((await start.settle(restarted, t.id)).outcome, 'finished');
  assert.equal((await restarted.thread(t.id)).round.n, 2); await restarted.close();
});
test('machine request carries multi-repo identity and 404 is refused', async () => {
  const t = beforeRound2({ multiRepo: true }); t.project = 'multi:group'; t.machine = 'm';
  t.multi_repo = { id: 'group', primary: 'primary', repos: [{ alias: 'primary', path: '/a', extra: true }, { alias: 'other', path: '/b' }] };
  const hub = harness(t, body => { assert.deepEqual(body.multi_repo, { id: 'group', primary: 'primary', repos: [{ alias: 'primary', path: '/a' }, { alias: 'other', path: '/b' }] }); throw Object.assign(Error('not found'), { status: 404 }); });
  await open(t, hub); assert.deepEqual(await start.settle(hub, t.id), { outcome: 'refused', reason: 'this machine needs updating' });
});

test('allowed reads every merged pull request at its current head', async t => {
  let open = false, offline = false;
  t.mock.method(gate, 'readPrView', async (url, fields) => {
    assert.equal(fields, 'state,headRefOid');
    if (offline) throw Error('offline');
    return { state: open && url.endsWith('/2') ? 'OPEN' : 'MERGED', headRefOid: url.endsWith('/2') ? 'b'.repeat(40) : 'c'.repeat(40) };
  });
  const thread = beforeRound2({ multiRepo: true });
  let result = await start.allowed({}, thread);
  assert.equal(result.ok, true);
  assert.equal(result.facts.heads.primary, 'c'.repeat(40));
  open = true; result = await start.allowed({}, thread); assert.equal(result.ok, false);
  offline = true; result = await start.allowed({}, thread); assert.match(result.reason, /couldn't reach GitHub/);
  const imported = beforeRound2({ imported: true });
  imported.cards = imported.cards.filter(c => c.kind !== 'done'); offline = false; open = false;
  result = await start.allowed({}, imported); assert.equal(result.ok, true); assert.equal(result.facts.done_card, null);
});

test('refusal checks active work without changing the thread', () => {
  const cases = [
    ['archived', t => { t.archived = true; }],
    ['handed off', t => { t.handed_off = true; }],
    ['new round', t => { t._round_start = { id: 'other' }; }],
    ['branch naming', t => { t.branch_unsure = true; }],
    ['agent', t => { t.sessions[1].status = 'waiting'; }],
    ['lead is still starting', t => { t.sessions[0].unanswered_start = {}; }],
    ['planning assignment', t => { t.sessions[1].planning = { launch: 'reserved' }; t.sessions[1].purpose = 'planning'; }],
    ['post-verification', t => { t.cards.push({ kind: 'post_verify', state: 'running' }); }],
    ['command', t => { t.cards.push({ kind: 'sudo', state: 'starting' }); }],
    ['replacement', t => { t._succession = { state: 'pending', phase: 'reserved', attempt_id: 'a' }; }],
    ['restart the lead to begin', t => { t.sessions[0].live = false; }],
    ['restart the lead first', t => { t.sessions[0].transport = 'native'; }],
  ];
  for (const [reason, change] of cases) {
    const thread = beforeRound2(); thread.active_lead = 'lead'; change(thread);
    const original = structuredClone(thread);
    assert.match(start.refusal({}, thread), new RegExp(reason), reason);
    assert.deepEqual(thread, original);
  }
});

test('begin refuses a disallowed thread and leaves it unchanged', async t => {
  const refused = async (reason, change, hubChange = () => {}) => {
    const thread = beforeRound2(); thread.machine = 'desk'; change(thread);
    const original = structuredClone(thread), hub = harness(thread); hubChange(hub);
    await assert.rejects(start.begin(hub, thread, input), error => error.status === 422 && reason.test(error.message));
    assert.deepEqual(thread, original);
  };
  const same = () => {};
  await refused(/package member/, thread => { thread.package_of = 'p'; });
  await refused(/completion with a pull request/, thread => { thread.cards = thread.cards.filter(c => c.kind !== 'done'); });
  await refused(/restart the lead first/, thread => { thread.sessions[0].transport = 'native'; });
  await refused(/this machine needs updating/, same, hub => { hub.call = async () => ({}); });
  await refused(/can't reach desk/, same, hub => { hub.call = async () => { throw Error('offline'); }; });
  t.mock.method(gate, 'readPrView', async () => ({ state: 'OPEN', headRefOid: 'a'.repeat(40) }));
  await refused(/must be merged/, same);
  const capable = beforeRound2(); Object.assign(capable.sessions[0], { transport: 'native', round_capable: true });
  assert.equal(start.refusal({}, capable), null);
});

test('settled and withdrawn work does not hold a start back', () => {
  const thread = beforeRound2();
  thread.cards.push({ kind: 'post_verify', state: 'running', answered: true }, { kind: 'command', state: 'waiting', retracted_at: 'now' }, { kind: 'sudo', state: 'waiting', replaced: true });
  assert.equal(start.refusal({}, thread), null);
});

test('the pages learn whether a round may start without asking GitHub or the machine', t => {
  t.mock.method(gate, 'readPrView', async () => { throw Error('asked GitHub'); });
  const hub = { call: () => { throw Error('asked the machine'); } };
  assert.deepEqual(start.publicState(hub, beforeRound2()), { allowed: true, reason: null });
  const member = beforeRound2(); member.package_of = 'p';
  assert.match(start.publicState(hub, member).reason, /package member/);
  const busy = beforeRound2(); busy.sessions[1].live = true;
  assert.deepEqual(start.publicState(hub, busy), { allowed: false, reason: 'an agent is still working or starting' });
  assert.equal(start.publicState(hub, finishedRound()).allowed, false);
});

// Startup and the timed sweep finish what an earlier hub left behind.
async function leftBehind(t, count = 1) {
  const dir = makeTempSync('round-sweep-'), stateDir = path.join(dir, 'state');
  const { Hub } = require('../app/hub.js');
  const first = new Hub({ stateDir, codeVersion: '' }); await first.state.init();
  first.call = async () => ({ thread_rounds: 1 });
  const ids = [];
  for (let i = 0; i < count; i++) {
    const thread = beforeRound2();
    thread.id = 'abcdef12345' + i; thread.branch = `wc/first/${thread.id}`; thread.sessions[0].branch = thread.branch;
    await first.save(thread);
    await first.withThread(thread.id, async () => start.begin(first, await first.thread(thread.id), input));
    const saved = await first.thread(thread.id);
    for (const session of saved.sessions) session.live = false;
    await first.save(saved);
    ids.push(thread.id);
  }
  await first.close();
  const hub = new Hub({ stateDir, codeVersion: '' });
  t.after(() => hub.close());
  return { hub, ids };
}
async function until(check, label) {
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) { if (await check()) return; await new Promise(r => setTimeout(r, 15)); }
  assert.fail(`${label} was not reached in time`);
}
test('a new hub finishes a pending start at startup without a live lead', async t => {
  const { hub, ids: [id] } = await leftBehind(t);
  const calls = [];
  hub.call = async (machine, route, method, body) => { if (route !== '/v1/thread-round') throw Error('offline'); calls.push(body); return finished(body); };
  await hub.init();
  await until(async () => (await hub.thread(id)).round?.n === 2, 'round 2');
  const saved = await hub.thread(id);
  assert.equal(calls.length, 1); assert.equal(start.pending(saved), false);
  assert.equal(saved.cards.filter(c => c.kind === 'round').length, 1);
  assert.deepEqual(hub.threadWork.ids('round_start'), []);
});
test('startup does not wait for a silent machine, and the next sweep finishes the start', async t => {
  const { hub, ids: [id] } = await leftBehind(t);
  let release, calls = 0; const silent = new Promise((resolve, reject) => { release = () => reject(Error('offline')); });
  hub.call = async (machine, route, method, body) => { if (route !== '/v1/thread-round') throw Error('offline'); return calls++ ? finished(body) : silent; };
  await hub.init();
  await until(() => calls === 1, 'the first call');
  assert.equal(start.pending(await hub.thread(id)), true);
  release(); await hub.roundStartPromise;
  assert.equal(start.pending(await hub.thread(id)), true);
  hub.waitTimer._onTimeout(); await hub.roundStartPromise;
  assert.equal(calls, 2); assert.equal((await hub.thread(id)).round.n, 2);
});
test('one failing start does not stop another, archived threads included', async t => {
  const { hub, ids } = await leftBehind(t, 2);
  await hub.state.init();
  const other = await hub.thread(ids[1]); other.archived = true; await hub.save(other);
  hub.call = async (machine, route, method, body) => { if (body.thread_id === ids[0]) throw Error('offline'); return finished(body); };
  await start.sweep(hub);
  assert.equal(start.pending(await hub.thread(ids[0])), true);
  assert.equal((await hub.thread(ids[1])).round.n, 2);
});

test('start saves, retries and enforces the lead and scope', async () => {
  const { Hub } = require('../app/hub.js');
  for (const first of ['finished', 'refused', 'incomplete']) {
    const dir = makeTempSync('round-command-'), hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: '' });
    await hub.state.init();
    const thread = beforeRound2();
    thread.follow_through = [{ id: 'decision', kind: 'card', lead: 'lead', state: 'confirmed', proof: 'proof', card_id: 'source', round: { source: 'direct', card: 'source', title: 'Second round', work: 'plan' } }];
    await hub.save(thread);
    let calls = 0;
    hub.call = async (machine, route, method, body) => {
      if (route === '/v1/status') return { thread_rounds: 1 };
      calls++;
      if (calls === 1 && first !== 'finished') return { outcome: first, reason: 'busy' };
      const answer = finished(body); answer.receipt.members[0].left_over = ['saved']; answer.receipt.members[0].saved = 'saved'; return answer;
    };
    const command = { record: 'decision', proof: 'proof', title: 'Second round', work: 'plan' };
    await assert.rejects(start.start(hub, thread.id, 'helper', command), e => e.status === 403);
    await assert.rejects(start.start(hub, thread.id, 'lead', { ...command, title: 'Changed' }), /different round scope/);
    assert.equal((await hub.thread(thread.id))._round_start, undefined);
    if (first !== 'finished') await assert.rejects(start.start(hub, thread.id, 'lead', command), e => e.status === (first === 'refused' ? 422 : 409) && /busy/.test(e.message));
    const answer = await start.start(hub, thread.id, 'lead', command);
    assert.equal(answer.ok, true); assert.equal(answer.notes.length, 2); assert.match(answer.notes[1], /Saved before round 2/);
    assert.deepEqual(await start.start(hub, thread.id, 'lead', command), answer);
    const saved = await hub.thread(thread.id); assert.equal(saved.cards.filter(c => c.kind === 'round').length, 1);
    saved.sessions[0].live = false; await hub.save(saved);
    await assert.rejects(start.start(hub, thread.id, 'lead', command), e => e.status === 403);
    await hub.close();
  }
});

test('round HTTP retries join a single machine operation and reject another machine', async () => {
  const http = require('node:http');
  const { Hub } = require('../app/hub.js');
  const routes = require('../app/routes.js');
  const hub = new Hub({ stateDir: path.join(makeTempSync('round-http-'), 'state'), codeVersion: '' }); await hub.state.init();
  const thread = beforeRound2(); thread.machine = 'hub';
  thread.follow_through = [{ id: 'decision', kind: 'card', lead: 'lead', state: 'confirmed', proof: 'proof', card_id: 'source', round: { source: 'direct', card: 'source', title: 'Second round', work: 'plan' } }];
  await hub.save(thread);
  hub.client.authenticatedMachine = async req => req.headers['x-secret'];
  let calls = 0, release, started;
  const blocked = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { started = resolve; });
  hub.call = async (machine, route, method, body) => { if (route === '/v1/status') return { thread_rounds: 1 }; calls++; started(); await blocked; return finished(body); };
  const server = http.createServer((req, res) => routes.handle(hub, req, res, new URL(req.url, 'http://localhost'), true).catch(e => { res.writeHead(500); res.end(e.message); }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}/wheelchair/api/machine/round`;
  const body = JSON.stringify({ action: 'start', calling_session: 'lead', record: 'decision', proof: 'proof', title: 'Second round', work: 'plan' });
  const post = secret => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-secret': secret }, body });
  try {
    assert.equal((await post('other')).status, 403);
    const a = post('hub'); await entered;
    const b = post('hub');
    await new Promise(resolve => setTimeout(resolve, 30)); release();
    const [one, two] = await Promise.all([a, b]); assert.equal(one.status, 200); assert.equal(two.status, 200);
    assert.deepEqual(await one.json(), await two.json()); assert.equal(calls, 1);
  } finally { release(); await new Promise(resolve => server.close(resolve)); await hub.close(); }
});
