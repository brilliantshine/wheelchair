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
  return { codeVersion: 'v', thread: async () => t, save: async () => {}, withThread: async (id, fn) => fn(),
    call: async (machine, route, method, body) => { if (route === '/v1/status') return { thread_rounds: 1, version: 'v' }; calls++; return reply ? reply(body) : finished(body); }, calls: () => calls };
}
function finished(b) { return { outcome: 'finished', receipt: { operation: b.operation, n: b.n, from: b.from, to: b.to, members: Object.entries(b.heads).map(([alias, tip]) => ({ alias, base: tip, tip, saved: null, left_over: [] })) } }; }
async function open(t, hub = harness(t), options = input) { await start.begin(hub, t, options); return hub; }
for (const options of [{}, { multiRepo: true }, { imported: true }, { targetPr: true }]) test(`finish fixture ${JSON.stringify(options)}`, async () => {
  const t = beforeRound2(options), expected = finishedRound(options), hub = harness(t);
  await start.begin(hub, t, input); const answer = await start.settle(hub, t.id);
  assert.equal(answer.outcome, 'finished');
  for (const key of ['slug', 'branch', 'target_pr', 'last_status', 'pinned']) assert.deepEqual(t[key], expected[key], key);
  assert.ok(t.local_run_id); assert.notEqual(t.local_run_id, t.rounds[0].local_run_id); assert.equal(t.sessions[0].local_run_id, t.local_run_id);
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
  const first = new Hub({ stateDir, codeVersion: 'v' }); await first.state.init();
  first.call = async () => ({ thread_rounds: 1, version: 'v' });
  await first.save(t); await first.withThread(t.id, async () => start.begin(first, await first.thread(t.id), input));
  await first.close();
  const restarted = new Hub({ stateDir, codeVersion: 'v' }); await restarted.state.init();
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
    ['private credential request', t => { t.private_secret_admissions = { a: { state: 'waiting', local_run_id: t.local_run_id } }; }],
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
  // Passing work refuses the start, not the choice; a missing lead is named.
  assert.deepEqual(start.publicState(hub, busy), { allowed: true, reason: null });
  assert.match(start.refusal(hub, busy), /agent is still working/);
  busy.sessions[0].live = false;
  assert.deepEqual(start.publicState(hub, busy), { allowed: true, reason: null, restart: 'restart the lead to begin' });
  busy._round_start = { id: 'x' };
  assert.deepEqual(start.publicState(hub, busy), { allowed: false, reason: 'a new round is starting', busy: true });
  assert.equal(start.publicState(hub, finishedRound()).allowed, false);
});

// Startup and the timed sweep finish what an earlier hub left behind.
async function leftBehind(t, count = 1) {
  const dir = makeTempSync('round-sweep-'), stateDir = path.join(dir, 'state');
  const { Hub } = require('../app/hub.js');
  const first = new Hub({ stateDir, codeVersion: 'v' }); await first.state.init();
  first.call = async () => ({ thread_rounds: 1, version: 'v' });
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
  const hub = new Hub({ stateDir, codeVersion: 'v' });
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
    const dir = makeTempSync('round-command-'), hub = new Hub({ stateDir: path.join(dir, 'state'), codeVersion: 'v' });
    await hub.state.init();
    const thread = beforeRound2();
    thread.follow_through = [{ id: 'decision', kind: 'card', lead: 'lead', input_id: 'input', state: 'confirmed', proof: 'proof', card_id: 'source', round: { source: 'direct', card: 'source', title: 'Second round', work: 'plan' } }];
    thread._round_choice = { input: 'input' };
    await hub.save(thread);
    let calls = 0;
    hub.call = async (machine, route, method, body) => {
      if (route === '/v1/status') return { thread_rounds: 1, version: 'v' };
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
  const hub = new Hub({ stateDir: path.join(makeTempSync('round-http-'), 'state'), codeVersion: 'v' }); await hub.state.init();
  const thread = beforeRound2(); thread.machine = 'hub';
  thread.follow_through = [{ id: 'decision', kind: 'card', lead: 'lead', input_id: 'input', state: 'confirmed', proof: 'proof', card_id: 'source', round: { source: 'direct', card: 'source', title: 'Second round', work: 'plan' } }];
  thread._round_choice = { input: 'input' };
  await hub.save(thread);
  hub.client.authenticatedMachine = async req => req.headers['x-secret'];
  let calls = 0, release, started;
  const blocked = new Promise(resolve => { release = resolve; });
  const entered = new Promise(resolve => { started = resolve; });
  hub.call = async (machine, route, method, body) => { if (route === '/v1/status') return { thread_rounds: 1, version: 'v' }; calls++; started(); await blocked; return finished(body); };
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

// ---- The saved next round and the saved lists, through the hub's own presses and cards ----

const LEAD = 'wc-abcdef123456-lead';
// A real hub over a finished round 1. `pr` is what GitHub says about its pull request.
// Hands a queued decision to the lead the way a delivery does.
async function handOver(edit, match) {
  let record;
  await edit(saved => {
    const follow = require('../app/follow-through.js');
    const lead = saved.sessions[0], entry = lead.queue.find(match);
    entry.submit_id = `submit-${entry.id}`;
    record = follow.reserve(saved, lead, entry);
    follow.publish(saved, lead, entry, record, entry.text);
    if (record.state === 'pending') record.state = 'confirmed';
    record.delivered_at = new Date().toISOString();
    lead.queue = saved.queues[lead.name] = lead.queue.filter(item => item !== entry);
    record = structuredClone(record);
  });
  return record;
}
async function world(t, { pr = 'MERGED', multiRepo = false, change = () => {}, stateDir = path.join(makeTempSync('round-next-'), 'state') } = {}) {
  const { Hub } = require('../app/hub.js');
  const w = { pr, starts: [], hubs: [] };
  t.mock.method(gate, 'readPrView', async () => ({ state: w.pr, headRefOid: 'a'.repeat(40) }));
  w.open = async () => {
    const hub = new Hub({ stateDir, codeVersion: 'v' }); await hub.state.init();
    w.hubs.push(hub); w.hub = hub;
    hub.call = async (machine, route, method, body) => {
      if (route === '/v1/status') return { thread_rounds: 1, version: 'v' };
      if (route === '/v1/thread-round') { w.starts.push(body); return w.answer ? w.answer(body) : finished(body); }
      throw Error('offline');
    };
    return hub;
  };
  t.after(async () => { for (const hub of w.hubs) await hub.close(); });
  await w.open();
  const thread = beforeRound2({ multiRepo });
  Object.assign(thread, { machine: 'hub', project: '/project', queues: {}, delivered_ids: [], sent: [] });
  thread.sessions[0].name = LEAD; thread.sessions[0].queue = [];
  thread.sessions[0].cli = 'claude'; thread.sessions[0].ready = true;
  for (const session of thread.sessions) if (session.started_by === 'lead') session.started_by = LEAD;
  for (const card of thread.cards) if (card.session === 'lead') card.session = LEAD;
  // A two-part plan's list, saved at Done.
  const deferred = thread.cards.find(c => c.id === 'deferred');
  Object.assign(deferred, { saved: 'open', bullets: [{ id: 'd1', text: 'Export to a file' }, { id: 'd2', text: 'Sort by date' }] });
  if (pr !== 'MERGED') { delete thread._completion_evidence; thread.cards = thread.cards.filter(c => c.kind !== 'merged'); }
  change(thread);
  await w.hub.save(thread);
  w.id = thread.id;
  w.read = () => w.hub.thread(w.id);
  w.edit = async fn => w.hub.withThread(w.id, async () => { const saved = await w.read(); fn(saved); await w.hub.save(saved); });
  w.queue = async () => (await w.read()).sessions.find(s => s.role === 'lead' && s.live)?.queue || [];
  w.decisions = async () => (await w.queue()).filter(entry => entry.follow?.round);
  w.press = (card, action, value, by) => w.hub.press(w.id, card, { action, value }, by);
  // The lead's question with a round option, asked about an earlier request.
  w.ask = async (round, id = 'request') => {
    await w.edit(saved => (saved.follow_through ||= []).push({ id, kind: 'chat', text: 'More please', input_id: `input-${id}`, at: '2026-01-01T12:00:00Z', lead: LEAD, submit_id: `s-${id}`, proof: `proof-${id}`, state: 'confirmed', budget: 1, waits: [], receipts: [`proof-${id}`] }));
    return w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'keep',
      options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
      consent: { record: id, proof: `proof-${id}`, actions: { keep: 'round', leave: 'none' } },
      round: { option: 'keep', when: 'after-merge', title: 'Search', work: 'plan', summary: 'Search filters', ...round } });
  };
  w.deliver = match => handOver(w.edit, match);
  w.command = record => start.start(w.hub, w.id, LEAD, { record: record.id, proof: record.proof, title: record.round.title, work: record.round.work, list: record.round.list });
  return w;
}
const card = (thread, id) => thread.cards.find(c => c.id === id);

test('pressing Save it as the next round saves it once and leaves nothing waiting', async t => {
  const w = await world(t, { pr: 'OPEN' });
  const question = await w.ask({ list: 'deferred' });
  await w.press(question.id, 'picked', 'Keep it');
  let saved = await w.read();
  const next = card(saved, saved.next_round.card);
  assert.deepEqual([next.kind, next.title, next.work, next.summary, next.list], ['next_round', 'Search', 'plan', 'Search filters', 'deferred']);
  assert.equal(saved.pinned.next_round.id, next.id);
  assert.equal(card(saved, 'deferred').saved, 'next');
  assert.equal(saved.follow_through.find(r => r.id === 'request').state, 'settled');
  const answer = await w.deliver(entry => entry.follow?.card_id === question.id);
  assert.equal(answer.state, 'settled'); assert.deepEqual(answer.evidence, { card: next.id });
  assert.deepEqual(start.nextState(w.hub, await w.read()), { card: next.id, title: 'Search', work: 'plan', list: 'deferred', state: 'waiting', reason: null, removable: true });
  await assert.rejects(w.press(question.id, 'picked', 'Keep it'), /already answered/);
});

test('accepting it in words saves it too', async t => {
  const w = await world(t, { pr: 'OPEN' });
  const question = await w.ask({});
  await w.press(question.id, 'answered', 'yes, do that next');
  assert.equal((await w.read()).next_round, undefined);
  const answer = await w.deliver(entry => entry.follow?.card_id === question.id);
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: answer.id, proof: answer.proof, outcome: 'done', consent: 'round' });
  const saved = await w.read();
  assert.equal(saved.next_round.title, 'Search');
  const record = saved.follow_through.find(r => r.id === answer.id);
  assert.equal(record.outcome, 'done'); assert.deepEqual(record.evidence, { card: saved.next_round.card });
});

test('a further request replaces the saved round and stops its undecided start', async t => {
  const w = await world(t);
  await w.edit(saved => { start.saveNext(saved, { title: 'Old', work: 'fix', summary: 'Old work', list: 'deferred' }); });
  const old = (await w.read()).next_round.card;
  await start.activate(w.hub, w.id);
  const decision = await w.deliver(entry => entry.follow?.round);
  const question = await w.ask({ title: 'Both', summary: 'Old work and search' });
  await w.press(question.id, 'picked', 'Keep it');
  const saved = await w.read();
  assert.equal(saved.next_round.title, 'Both'); assert.notEqual(saved.next_round.card, old);
  assert.equal(card(saved, old).replaced, true);
  assert.equal(saved.follow_through.find(r => r.id === decision.id).outcome, 'stopped');
  assert.equal(card(saved, 'deferred').saved, 'open', 'the list the replaced round named is free again');
  await assert.rejects(w.command(decision), /already stopped/);
  assert.equal(w.starts.length, 0);
});

test('an answer that arrives once the start is pending changes nothing', async t => {
  const w = await world(t);
  const question = await w.ask({});
  await w.edit(saved => { start.saveNext(saved, { title: 'Old', work: 'fix', summary: 'Old work' }); saved._round_start = { id: 'x', next: saved.next_round.card }; });
  const before = await w.read();
  await assert.rejects(w.press(question.id, 'picked', 'Keep it'), /already started/);
  await assert.rejects(w.press(before.next_round.card, 'removed'), e => e.status === 409 && /already starting/.test(e.message));
  assert.deepEqual((await w.read()).next_round, before.next_round);
  assert.equal(card(await w.read(), question.id).answered, false);
});

test('Remove drops the saved round, frees its list and stops its decision, with or without a lead', async t => {
  for (const [lead, given] of [[true, false], [true, true], [false, false]]) {
    const w = await world(t);
    await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work', list: 'deferred' }); });
    let decision;
    if (lead) { await start.activate(w.hub, w.id); if (given) decision = await w.deliver(entry => entry.follow?.round); }
    else await w.edit(saved => { saved.sessions[0].live = false; });
    const id = (await w.read()).next_round.card;
    await w.press(id, 'removed');
    const saved = await w.read();
    assert.equal(saved.next_round, undefined); assert.equal(saved.pinned.next_round, undefined);
    assert.equal(card(saved, id).answered, true); assert.equal(card(saved, 'deferred').saved, 'open');
    assert.equal(saved.sessions[0].queue.some(entry => entry.follow?.round), false);
    assert.equal(saved.sessions[0].queue.some(entry => entry.text === `[card ${id}] removed: next round`), lead);
    if (given) await assert.rejects(w.command(decision), /already stopped/);
    await assert.rejects(w.press(id, 'removed'), /already answered/);
  }
});

test('a saved round starts once, by itself, after the merge and the last helper (C3, hub side)', async t => {
  const w = await world(t, { pr: 'OPEN', change: thread => { thread.sessions[1].live = true; thread.sessions[1].status = 'ready'; } });
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await start.sweep(w.hub);
  assert.equal((await w.decisions()).length, 0);
  w.pr = 'MERGED';
  // The hub restarts between the merge and the sweep that sees it.
  await w.hub.close(); await w.open();
  await start.sweep(w.hub);
  assert.equal((await w.decisions()).length, 0, 'a helper is still working');
  assert.match((await w.read()).next_round.waiting, /agent is still working/);
  await w.edit(saved => { saved.sessions[1].live = false; saved.sessions[1].status = 'stopped'; });
  await Promise.all([start.sweep(w.hub), start.activate(w.hub, w.id), start.sweep(w.hub)]);
  const [entry, ...more] = await w.decisions();
  assert.equal(more.length, 0);
  assert.match(entry.text, /^\[card .*\] next round: Next$/);
  await start.sweep(w.hub);
  assert.equal((await w.decisions()).length, 1);
  const decision = await w.deliver(item => item.id === entry.id);
  assert.equal(decision.id, (await w.read()).next_round.record);
  await w.command(decision);
  const saved = await w.read();
  assert.equal(saved.round.n, 2); assert.equal(saved.next_round, undefined); assert.equal(saved.pinned.next_round, undefined);
  assert.equal(saved.cards.filter(c => c.kind === 'round').length, 1);
  assert.deepEqual(w.hub.threadWork.ids('next_round'), []);
  // The lost reply's command, repeated.
  assert.equal((await w.command(decision)).n, 2);
  assert.equal(w.starts.length, 1);
});

test('a saved round waits for a lead, and a closed pull request keeps it', async t => {
  const w = await world(t, { change: thread => { thread.sessions[0].live = false; } });
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await start.sweep(w.hub);
  assert.equal(start.nextState(w.hub, await w.read()).state, 'restart');
  await w.edit(saved => { saved.sessions[0].live = true; });
  start.wake(w.hub, w.id); await Promise.all(w.hub.deliveryJobs);
  assert.equal((await w.decisions()).length, 1);
  // Starting only once the lead has the decision; Remove works until the start itself is pending.
  const stands = async () => { const { state, removable } = start.nextState(w.hub, await w.read()); return [state, removable]; };
  assert.deepEqual(await stands(), ['waiting', true]);
  await w.deliver(entry => entry.follow?.round);
  assert.deepEqual(await stands(), ['starting', true]);
  await w.edit(saved => { saved._round_start = { id: 'x', next: saved.next_round.card }; });
  assert.deepEqual(await stands(), ['starting', false]);

  const closed = await world(t, { pr: 'CLOSED' });
  await closed.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await start.sweep(closed.hub);
  assert.equal((await closed.decisions()).length, 0);
  assert.equal(start.nextState(closed.hub, await closed.read()).state, 'waiting');
});

test('a pull request closed without merging is told to the lead once, and again if it is reopened and closed', async t => {
  const w = await world(t, { pr: 'OPEN' });
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  const told = async () => (await w.queue()).filter(entry => /closed without merging/.test(entry.text));
  const stands = async () => { const { state, reason } = start.nextState(w.hub, await w.read()); return [state, reason]; };
  await start.sweep(w.hub);
  assert.equal((await told()).length, 0); assert.deepEqual(await stands(), ['waiting', null]);
  w.pr = 'CLOSED';
  await start.sweep(w.hub); await start.sweep(w.hub);
  const [note, ...more] = await told();
  assert.equal(more.length, 0); assert.equal(note.source, 'app');
  assert.match(note.text, /^\[wc:from app\] .*The next round "Next" stays saved.*Ask the user/);
  assert.deepEqual(await stands(), ['waiting', 'the pull request was closed without merging']);
  // GitHub not answering says nothing about it.
  w.pr = null; gate.readPrView.mock.mockImplementation(async () => { if (!w.pr) throw Error('offline'); return { state: w.pr, headRefOid: 'a'.repeat(40) }; });
  await start.sweep(w.hub); w.pr = 'CLOSED'; await start.sweep(w.hub);
  assert.equal((await told()).length, 1);
  w.pr = 'OPEN'; await start.sweep(w.hub);
  assert.deepEqual(await stands(), ['waiting', null]);
  w.pr = 'CLOSED'; await start.sweep(w.hub);
  assert.equal((await told()).length, 2);
  w.pr = 'MERGED'; await start.sweep(w.hub);
  assert.equal((await w.decisions()).length, 1, 'it still starts after a merge');
});

test('a closed pull request is told whichever of the round\'s pull requests it is', async t => {
  for (const states of [['OPEN', 'CLOSED'], ['CLOSED', 'OPEN'], ['MERGED', 'CLOSED']]) {
    t.mock.restoreAll();
    t.mock.method(gate, 'readPrView', async url => ({ state: states[url.endsWith('/2') ? 1 : 0], headRefOid: 'a'.repeat(40) }));
    const { ok, unmerged, closed } = await start.allowed({}, beforeRound2({ multiRepo: true }));
    assert.deepEqual([ok, unmerged, closed], [false, true, true], states.join());
  }
});

test('a typed request that covers a saved list may name one the saved next round holds', async t => {
  const w = await world(t);
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work', list: 'deferred' }); });
  await w.press('merged', 'next-round', 'Do the saved things');
  assert.equal(card(await w.read(), 'deferred').saved, 'next');
  const decision = await w.deliver(entry => entry.follow?.round?.source === 'merged');
  const run = list => start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: 'Saved things', work: 'plan', list });
  await assert.rejects(run('nothing'), /no such saved list/);
  await run('deferred');
  const saved = await w.read();
  assert.equal(saved.round.title, 'Saved things'); assert.equal(card(saved, 'deferred').saved, 'started');
});

test('the saved round says why its last try was refused', async t => {
  const w = await world(t);
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await start.activate(w.hub, w.id);
  const decision = await w.deliver(entry => entry.follow?.round);
  w.answer = () => ({ outcome: 'refused', reason: 'a merge is in progress' });
  await assert.rejects(w.command(decision), /a merge is in progress/);
  assert.deepEqual([start.nextState(w.hub, await w.read()).state, start.nextState(w.hub, await w.read()).reason], ['blocked', 'a merge is in progress']);
  w.answer = null;
  await w.command(decision);
  assert.equal((await w.read()).round.title, 'Next');
});

test('Keep going here sends the typed request as a round decision, once', async t => {
  const w = await world(t);
  await assert.rejects(w.press('merged', 'next-round', '  '), e => e.status === 400);
  const [one, two] = await Promise.allSettled([w.press('merged', 'next-round', 'Add search'), w.press('merged', 'next-round', 'Add search')]);
  assert.deepEqual([one.status, two.status].sort(), ['fulfilled', 'rejected']);
  const saved = await w.read(), [entry, ...more] = await w.decisions();
  assert.equal(more.length, 0); assert.equal(entry.text, '[card merged] next round: Add search');
  assert.deepEqual(entry.follow.round, { source: 'merged', card: 'merged', summary: 'Add search' });
  assert.equal(card(saved, 'merged').answered, true);
  const decision = await w.deliver(item => item.id === entry.id);
  const answer = await start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: 'Search', work: 'fix' });
  assert.equal(answer.title, 'Search');
  // Round 1's merged card no longer takes a request.
  await assert.rejects(w.press('merged', 'next-round', 'More'), /already answered/);
});

test('without a lead the typed request stays on the merged card', async t => {
  const w = await world(t, { change: thread => { thread.sessions[0].live = false; } });
  await assert.rejects(w.press('merged', 'next-round', 'Add search'), /restart the lead to begin/);
  let saved = await w.read();
  assert.equal(card(saved, 'merged').next_text, 'Add search'); assert.equal(card(saved, 'merged').answered, false);
  await w.edit(thread => { thread.sessions[0].live = true; });
  await w.press('merged', 'next-round', 'Add search', 'assistant');
  saved = await w.read();
  assert.equal(card(saved, 'merged').next_text, undefined); assert.equal(card(saved, 'merged').answered_by, 'assistant');
  assert.match((await w.queue()).at(-1).text, /^\[wc:assistant\] \[card merged\] next round: Add search$/);
});

test('Start this next plans exactly the saved items and uses the list', async t => {
  const w = await world(t);
  await w.press('deferred', 'start-saved');
  assert.equal(card(await w.read(), 'deferred').saved, 'starting');
  const decision = await w.deliver(entry => entry.follow?.round);
  assert.deepEqual(decision.round, { source: 'saved', card: 'deferred', title: 'Saved for later: Export to a file', work: 'plan', summary: 'Export to a file\nSort by date', list: 'deferred' });
  await assert.rejects(start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: decision.round.title, work: 'fix', list: 'deferred' }), /different round scope/);
  await w.command(decision);
  assert.equal(card(await w.read(), 'deferred').saved, 'started');
  assert.equal((await w.read()).round.work, 'plan');
});

test('a pull request merged at another commit than the Done still lets a round start', async t => {
  const completion = require('../app/completion-merges.js');
  const w = await world(t, { change: thread => {
    delete thread._completion_evidence; thread.cards = thread.cards.filter(c => c.kind !== 'merged');
    completion.record(thread, completion.canonical(thread), [{ pr_url: 'https://github.com/example/repo/pull/1', state: 'MERGED', head: 'c'.repeat(40) }]);
  } });
  assert.equal(completion.isMerged(await w.read()), false);
  assert.equal(start.publicState(w.hub, await w.read()).allowed, true);
  await w.press('deferred', 'start-saved');
  await w.command(await w.deliver(entry => entry.follow?.round));
  assert.equal((await w.read()).round.n, 2);
});

const named = (thread, id) => thread.follow_through.find(r => r.id === id);
const stopWith = (w, decision) => w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: decision.id, proof: decision.proof, outcome: 'stopped' });

test('the newest choice wins, whichever way each one was made, and the replaced one starts nothing', async t => {
  const list2 = thread => thread.cards.push({ ...structuredClone(thread.cards.find(c => c.id === 'deferred')), id: 'list-2' });
  const ways = {
    merged: async w => { await w.press('merged', 'next-round', 'Add search'); return w.deliver(entry => entry.follow?.round?.source === 'merged'); },
    list: async w => { await w.press('deferred', 'start-saved'); return w.deliver(entry => entry.follow?.round?.card === 'deferred'); },
    'list-2': async w => { await w.press('list-2', 'start-saved'); return w.deliver(entry => entry.follow?.round?.card === 'list-2'); },
    button: async w => { const q = await w.ask({ when: 'now' }, 'button'); await w.press(q.id, 'picked', 'Keep it'); return w.deliver(entry => entry.follow?.card_id === q.id); },
    typed: async w => {
      const q = await w.ask({ when: 'now' }, 'typed'); await w.press(q.id, 'answered', 'yes, here');
      const answer = await w.deliver(entry => entry.follow?.card_id === q.id);
      await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: answer.id, proof: answer.proof, outcome: 'working', consent: 'round' });
      return answer;
    },
  };
  const run = (w, decision) => start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: decision.round?.title || 'Search', work: 'plan', list: decision.round?.list });
  for (const [first, second] of [['merged', 'list'], ['list', 'merged'], ['list', 'list-2'], ['button', 'merged'], ['typed', 'list'], ['list', 'typed'], ['merged', 'button']]) {
    const label = `${first} then ${second}`, w = await world(t, { change: list2 });
    const old = await ways[first](w);
    assert.equal(start.publicState(w.hub, await w.read()).allowed, true, label);
    const newest = await ways[second](w);
    assert.equal(named(await w.read(), old.id).outcome, 'superseded', label);
    await assert.rejects(run(w, old), e => e.status === 409 && /replaced by a newer one/.test(e.message), label);
    assert.equal(w.starts.length, 0, label);
    // The same answer while the newer one is switching branches.
    w.answer = () => ({ outcome: 'incomplete', reason: 'still switching' });
    await assert.rejects(run(w, newest), /still switching/, label);
    await assert.rejects(run(w, old), e => e.status === 409 && /replaced by a newer one/.test(e.message), label);
    assert.ok(w.starts.every(body => body.operation === newest.id), label);
    w.answer = null;
    await run(w, newest);
    assert.equal((await w.read()).round.decision, newest.id, label);
    assert.equal(card(await w.read(), 'deferred').saved, second === 'list' ? 'started' : 'open', label);
  }
});

test('a choice replaced before the lead got it tells the lead so', async t => {
  const w = await world(t);
  await w.press('merged', 'next-round', 'Add search');
  await w.press('deferred', 'start-saved');
  const old = await w.deliver(entry => entry.follow?.round?.source === 'merged');
  assert.match(require('../app/follow-through-consent.js').roundInstructions(await w.read(), old), /newer choice replaced this one/);
  await assert.rejects(start.start(w.hub, w.id, LEAD, { record: old.id, proof: old.proof, title: 'Search', work: 'fix' }), /replaced by a newer one/);
});

test('a list on its way can be chosen again, moved or left until its round begins', async t => {
  for (const action of ['start-saved', 'move-saved', 'leave-saved']) {
    const w = await world(t);
    await w.press('deferred', 'start-saved');
    const old = await w.deliver(entry => entry.follow?.round);
    await w.press('deferred', action);
    assert.equal(card(await w.read(), 'deferred').saved, { 'start-saved': 'starting', 'move-saved': 'moved', 'leave-saved': 'left' }[action]);
    await assert.rejects(w.command(old), /replaced by a newer one/);
    if (action === 'start-saved') {
      const again = await w.deliver(entry => entry.follow?.round);
      await w.edit(saved => { saved._round_start = { id: again.id, list: 'deferred' }; });
      await assert.rejects(w.press('deferred', 'leave-saved'), e => e.status === 409 && /already starting/.test(e.message));
    }
  }
});

// Attempt 3, gap 1.
test('a lead that dies with a choice it never proved it got leaves every button working', async t => {
  const follow = require('../app/follow-through.js');
  for (const readable of [true, false]) {
    const w = await world(t);
    const question = await w.ask({ when: 'now' });
    await w.press('deferred', 'start-saved');
    let old;
    await w.edit(saved => {
      const lead = saved.sessions[0], entry = lead.queue.find(item => item.follow?.round);
      entry.submit_id = 'crashed';
      old = follow.reserve(saved, lead, entry);
      follow.publish(saved, lead, entry, old, entry.text);
      follow.delivered(w.hub, saved, lead, entry, {});
      lead.queue = saved.queues[lead.name] = [];
      Object.assign(lead, { live: false, status: 'ended' });
      saved.sessions.push({ ...structuredClone(lead), name: `${LEAD}-2`, live: true, status: 'ready', turn_ended: true });
      saved.active_lead = `${LEAD}-2`;
      if (readable) old.looked = true;
      follow.transfer(saved, `${LEAD}-2`);
      follow.boundary(w.hub, saved, saved.sessions.at(-1));
      old = structuredClone(old);
    });
    assert.deepEqual([old.state, old.ended_at], ['pending', undefined], 'nothing ever ends this request');
    assert.equal(start.publicState(w.hub, await w.read()).allowed, true);
    await w.press('deferred', 'start-saved');
    await w.press('merged', 'next-round', 'Add search');
    await w.press(question.id, 'picked', 'Keep it');
    const saved = await w.read();
    assert.equal(named(saved, old.id).outcome, 'superseded');
    assert.equal(card(saved, 'deferred').saved, 'open');
    assert.equal(saved._round_choice.input, saved.sessions.at(-1).queue.at(-1).id);
  }
});

// Attempt 3, gap 2.
test('a saved round that was stopped or passed over starts by itself after the next merge', async t => {
  const follow = require('../app/follow-through.js');
  for (const why of ['stopped by the lead', 'stopped by the user', 'passed over']) {
    const w = await world(t);
    await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
    await start.activate(w.hub, w.id);
    const next = await w.deliver(entry => entry.follow?.round);
    if (why === 'stopped by the lead') await stopWith(w, next);
    if (why === 'stopped by the user') await w.edit(saved => follow.interrupt(saved, saved.sessions[0], 'stopped'));
    if (why !== 'passed over') {
      const stands = start.nextState(w.hub, await w.read());
      assert.deepEqual([stands.state, stands.reason], ['waiting', 'it was stopped; it starts after the next merge'], why);
      await assert.rejects(w.command(next), /already stopped; it cannot start a round/, why);
      assert.equal(w.starts.length, 0);
      await start.activate(w.hub, w.id);
      assert.equal((await w.decisions()).length, 0, 'not again for this merge');
    }
    await w.press('merged', 'next-round', 'Add search');
    let saved = await w.read();
    const { state, reason } = start.nextState(w.hub, saved);
    assert.equal(state, 'waiting', why); assert.match(reason, /it starts after the next merge$/, why);
    await start.activate(w.hub, w.id);
    const [choice, ...more] = await w.decisions();
    assert.equal(more.length, 0); assert.equal(choice.follow.round.source, 'merged');
    const typed = await w.deliver(entry => entry.follow?.round);
    await start.start(w.hub, w.id, LEAD, { record: typed.id, proof: typed.proof, title: 'Search', work: 'fix' });
    saved = await w.read();
    assert.equal(saved.round.title, 'Search'); assert.equal(saved.pinned.next_round.id, saved.next_round.card);
    assert.deepEqual([start.nextState(w.hub, saved).state, start.nextState(w.hub, saved).reason], ['waiting', null], why);
    await start.activate(w.hub, w.id);
    assert.equal((await w.decisions()).length, 0, 'round 2 has not merged');
    // Round 2 ships and merges.
    await w.edit(thread => {
      const done = { ...structuredClone(thread.cards.find(c => c.kind === 'done')), id: 'done-2', pr_url: 'https://github.com/example/repo/pull/2', at: new Date().toISOString() };
      thread.cards.push(done);
    });
    await start.activate(w.hub, w.id);
    const again = await w.deliver(entry => entry.follow?.round?.source === 'next_round');
    await w.command(again);
    saved = await w.read();
    assert.deepEqual([saved.round.n, saved.round.title, saved.next_round], [3, 'Next', undefined], why);
  }
});

// Attempt 4.
const classify = (w, record, consent = 'round') => w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: record.id, proof: record.proof, outcome: consent === 'round' ? 'working' : 'stopped', consent });
test('an answer in words counts from when it was sent, not from when the lead accepts it', async t => {
  for (const newer of [w => w.press('merged', 'next-round', 'Add search'), w => w.press('deferred', 'start-saved')]) {
    const w = await world(t);
    const question = await w.ask({ when: 'now' });
    await w.press(question.id, 'answered', 'yes, here');
    await new Promise(resolve => setTimeout(resolve, 5));
    await newer(w);
    const typed = await w.deliver(entry => entry.follow?.card_id === question.id);
    const before = (await w.read())._round_choice;
    await assert.rejects(classify(w, typed), e => e.status === 409 && /newer choice replaced that answer/.test(e.message));
    assert.deepEqual((await w.read())._round_choice, before);
    await classify(w, typed, 'none');
    const choice = await w.deliver(entry => entry.follow?.round);
    await start.start(w.hub, w.id, LEAD, { record: choice.id, proof: choice.proof, title: choice.round.title || 'Search', work: 'plan', list: choice.round.list });
    assert.equal((await w.read()).round.decision, choice.id);
  }
  const w = await world(t, { pr: 'OPEN' });
  const old = await w.ask({ title: 'Old scope' }, 'old'), next = await w.ask({ title: 'Newer scope' }, 'next');
  await w.press(old.id, 'answered', 'yes save it');
  await new Promise(resolve => setTimeout(resolve, 5));
  await w.press(next.id, 'picked', 'Keep it');
  const typed = await w.deliver(entry => entry.follow?.card_id === old.id);
  await assert.rejects(classify(w, typed), /newer choice replaced that answer/);
  assert.equal((await w.read()).next_round.title, 'Newer scope');
});

test('an answer in words takes the place of a round the app started by itself', async t => {
  const w = await world(t);
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  const question = await w.ask({ when: 'now' });
  await w.press(question.id, 'answered', 'yes, here');
  await new Promise(resolve => setTimeout(resolve, 5));
  await start.activate(w.hub, w.id);
  const typed = await w.deliver(entry => entry.follow?.card_id === question.id);
  await classify(w, typed);
  const saved = await w.read();
  assert.equal(saved._round_choice.input, typed.input_id);
  assert.equal(start.nextState(w.hub, saved).reason, 'another round was chosen first; it starts after the next merge');
});

test('a saved round whose lead died with it is given to the next lead', async t => {
  const follow = require('../app/follow-through.js');
  const w = await world(t);
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await start.activate(w.hub, w.id);
  let old;
  await w.edit(saved => {
    const lead = saved.sessions[0], entry = lead.queue.find(item => item.follow?.round);
    entry.submit_id = 'crashed';
    old = follow.reserve(saved, lead, entry);
    follow.publish(saved, lead, entry, old, entry.text);
    follow.delivered(w.hub, saved, lead, entry, {});
    lead.queue = saved.queues[lead.name] = [];
  });
  assert.equal(start.nextState(w.hub, await w.read()).state, 'starting');
  await w.edit(saved => { Object.assign(saved.sessions[0], { live: false, status: 'ended' }); });
  assert.deepEqual([start.nextState(w.hub, await w.read()).state, start.nextState(w.hub, await w.read()).reason], ['restart', 'restart the lead to begin']);
  await w.edit(saved => {
    saved.sessions.push({ ...structuredClone(saved.sessions[0]), name: `${LEAD}-2`, live: true, status: 'ready', turn_ended: true });
    saved.active_lead = `${LEAD}-2`;
    follow.transfer(saved, `${LEAD}-2`); follow.boundary(w.hub, saved, saved.sessions.at(-1));
  });
  await start.sweep(w.hub); await start.sweep(w.hub);
  const saved = await w.read(), again = saved.sessions.at(-1).queue.filter(entry => entry.follow?.round);
  assert.equal(again.length, 1); assert.equal(saved._round_choice.input, again[0].id);
  assert.equal(named(saved, old.id).outcome, 'superseded');
});

test('a usage limit does not send a saved round away: its lead can go on, and a dead one is replaced', async t => {
  const follow = require('../app/follow-through.js');
  for (const dies of [false, true]) {
    const w = await world(t);
    await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
    await start.activate(w.hub, w.id);
    const next = await w.deliver(entry => entry.follow?.round);
    await w.edit(saved => follow.interrupt(saved, saved.sessions[0], 'limit'));
    const { state, reason, removable } = start.nextState(w.hub, await w.read());
    assert.deepEqual([state, reason, removable], ['blocked', 'the lead stopped before starting it', true]);
    if (!dies) { await w.command(next); assert.equal((await w.read()).round.title, 'Next'); continue; }
    await w.edit(saved => {
      Object.assign(saved.sessions[0], { live: false, status: 'ended' });
      saved.sessions.push({ ...structuredClone(saved.sessions[0]), name: `${LEAD}-2`, live: true, status: 'ready', turn_ended: true, queue: [] });
      saved.active_lead = `${LEAD}-2`;
    });
    await start.sweep(w.hub); await start.sweep(w.hub);
    assert.equal((await w.read()).sessions.at(-1).queue.filter(entry => entry.follow?.round).length, 1);
  }
});

// Attempt 6.
test('an answer in words for a list that was left or moved is refused and leaves the saved round alone', async t => {
  for (const action of ['leave-saved', 'move-saved']) for (const when of ['now', 'after-merge']) {
    const w = await world(t);
    const question = await w.ask({ when, list: 'deferred' });
    await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }, '2026-01-01T00:00:00Z'); });
    await w.press(question.id, 'answered', 'yes, here');
    const typed = await w.deliver(entry => entry.follow?.card_id === question.id);
    await w.press('deferred', action);
    const before = await w.read();
    await assert.rejects(classify(w, typed), e => e.status === 422 && /that saved list was already (left|moved)/.test(e.message));
    const after = await w.read();
    assert.deepEqual([after.next_round, after._round_choice], [before.next_round, before._round_choice]);
    await classify(w, typed, 'none');
    await start.sweep(w.hub);
    assert.equal((await w.decisions()).length, 1, 'the saved round is still next');
  }
});

// Attempt 5.
test('a saved round is not starting until its decision has reached the lead', async t => {
  const follow = require('../app/follow-through.js');
  const w = await world(t);
  await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await start.activate(w.hub, w.id);
  const where = async () => { const { state, reason } = start.nextState(w.hub, await w.read()); return [state, reason]; };
  assert.deepEqual(await where(), ['waiting', 'the lead gets it next']);
  let entry;
  // Submitted, and the machine has not answered yet.
  await w.edit(saved => {
    const lead = saved.sessions[0]; entry = lead.queue.find(item => item.follow?.round);
    entry.submit_id = 'sent';
    follow.publish(saved, lead, entry, follow.reserve(saved, lead, entry), entry.text);
  });
  assert.deepEqual(await where(), ['waiting', 'the lead gets it next']);
  await start.sweep(w.hub);
  assert.equal((await w.decisions()).length, 1, 'it is not sent twice');
  await w.edit(saved => {
    const lead = saved.sessions[0];
    lead.queue = saved.queues[lead.name] = lead.queue.filter(item => item.id !== entry.id);
    follow.delivered(w.hub, saved, lead, entry, {});
  });
  assert.deepEqual(await where(), ['starting', null]);
});

test('a saved round handed to a new lead with its turns used up is given to that lead', async t => {
  const follow = require('../app/follow-through.js');
  for (const spent of [true, false]) {
    const w = await world(t);
    await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
    await start.activate(w.hub, w.id);
    const old = await w.deliver(entry => entry.follow?.round);
    if (spent) await w.edit(saved => follow.interrupt(saved, saved.sessions[0], 'limit'));
    await w.edit(saved => {
      Object.assign(saved.sessions[0], { live: false, status: 'ended' });
      saved.sessions.push({ ...structuredClone(saved.sessions[0]), name: `${LEAD}-2`, live: true, status: 'ready', turn_ended: true, queue: [] });
      saved.active_lead = `${LEAD}-2`;
      follow.transfer(saved, `${LEAD}-2`);
    });
    assert.equal(named(await w.read(), old.id).lead, `${LEAD}-2`, 'the ordinary handover came first');
    assert.notEqual(start.nextState(w.hub, await w.read()).state, 'starting');
    await start.sweep(w.hub); await start.sweep(w.hub);
    const saved = await w.read(), again = saved.sessions.at(-1).queue.filter(entry => entry.follow?.round);
    assert.equal(again.length, 1); assert.equal(named(saved, old.id).outcome, 'superseded');
    let next;
    await w.edit(thread => {
      const lead = thread.sessions.at(-1), entry = lead.queue.find(item => item.follow?.round);
      entry.submit_id = 'second';
      next = follow.reserve(thread, lead, entry);
      follow.publish(thread, lead, entry, next, entry.text);
      lead.queue = thread.queues[lead.name] = [];
      follow.delivered(w.hub, thread, lead, entry, {});
      follow.confirm(w.hub, thread, next);
    });
    assert.equal(start.nextState(w.hub, await w.read()).state, 'starting');
    await start.start(w.hub, w.id, `${LEAD}-2`, { record: next.id, proof: next.proof, title: 'Next', work: 'fix' });
    assert.equal((await w.read()).round.title, 'Next');
  }
});

test('removing or stopping the newest choice does not bring back the one it replaced', async t => {
  const later = () => new Promise(resolve => setTimeout(resolve, 5));
  const w = await world(t, { pr: 'OPEN' });
  const old = await w.ask({ title: 'Old scope' }, 'old'), newer = await w.ask({ title: 'Newer scope' }, 'newer');
  await w.press(old.id, 'answered', 'yes save it');
  await later();
  await w.press(newer.id, 'picked', 'Keep it');
  const typed = await w.deliver(entry => entry.follow?.card_id === old.id);
  await w.press((await w.read()).next_round.card, 'removed');
  await assert.rejects(classify(w, typed), e => e.status === 409 && /newer choice replaced that answer/.test(e.message));
  assert.equal((await w.read()).next_round, undefined);
  // One the user makes after that still counts.
  const last = await w.ask({ title: 'Last scope' }, 'last');
  await later();
  await w.press(last.id, 'answered', 'yes, this one');
  await classify(w, await w.deliver(entry => entry.follow?.card_id === last.id));
  assert.equal((await w.read()).next_round.title, 'Last scope');

  const now = await world(t);
  const first = await now.ask({ when: 'now' });
  await now.press(first.id, 'answered', 'yes, here');
  await later();
  await now.press('merged', 'next-round', 'Add search');
  const words = await now.deliver(entry => entry.follow?.card_id === first.id);
  await stopWith(now, await now.deliver(entry => entry.follow?.round));
  await assert.rejects(classify(now, words), /newer choice replaced that answer/);
  assert.equal((await now.read())._round_choice, undefined);
  assert.equal((await now.hub.chat(now.id)).thread._round_newest, undefined);
  const { listThreads } = require('../app/routes.js');
  assert.equal((await listThreads(now.hub)).find(row => row.id === now.id)._round_newest, undefined);
});

test('a request the user turned down on its question starts nothing', async t => {
  for (const answer of [['picked', 'Leave it'], ['answered', 'no, leave it']]) {
    const w = await world(t);
    await w.press('merged', 'next-round', 'Redesign billing');
    const typed = await w.deliver(entry => entry.follow?.round);
    const question = await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'question', fits: 'Next', question: 'Where?', why: 'Unrelated', leaning: 'leave',
      options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
      consent: { record: typed.id, proof: typed.proof, actions: { keep: 'round', leave: 'none' } },
      round: { option: 'keep', when: 'now', title: 'Billing', work: 'plan', summary: 'Redesign billing' } });
    await w.press(question.id, ...answer);
    assert.equal((await w.read())._round_choice, undefined);
    await assert.rejects(start.start(w.hub, w.id, LEAD, { record: typed.id, proof: typed.proof, title: 'Billing', work: 'plan' }), e => e.status === 409 && /starts nothing/.test(e.message));
    assert.equal(w.starts.length, 0);
  }
});

test('a round saved while a choice is with the lead waits and says why', async t => {
  const w = await world(t);
  const question = await w.ask({});
  await w.press('merged', 'next-round', 'Add search');
  await w.press(question.id, 'picked', 'Keep it');
  await start.activate(w.hub, w.id);
  assert.deepEqual((await w.decisions()).map(entry => entry.follow.round.source), ['merged']);
  const { state, reason, removable } = start.nextState(w.hub, await w.read());
  assert.deepEqual([state, reason, removable], ['waiting', 'another round was chosen first; it starts after the next merge', true]);
});

test('a choice whose turn was stopped or used up no longer says its list is starting', async t => {
  const follow = require('../app/follow-through.js');
  const spent = (hub, thread) => { const record = thread.follow_through.find(r => r.round); record.budget = 0; follow.boundary(hub, thread, thread.sessions[0]); };
  for (const drop of [(hub, thread) => follow.interrupt(thread, thread.sessions[0], 'stopped'), (hub, thread) => follow.interrupt(thread, thread.sessions[0], 'limit'), spent]) {
    const w = await world(t);
    await w.press('deferred', 'start-saved');
    await w.deliver(entry => entry.follow?.round);
    assert.equal(card(await w.read(), 'deferred').saved, 'starting');
    await w.edit(saved => drop(w.hub, saved));
    assert.equal(card(await w.read(), 'deferred').saved, 'open');
  }
});

test('a stopped choice the lead picks up again still starts, unless another was accepted', async t => {
  const follow = require('../app/follow-through.js');
  const w = await world(t);
  await w.press('deferred', 'start-saved');
  const decision = await w.deliver(entry => entry.follow?.round);
  await w.edit(saved => follow.interrupt(saved, saved.sessions[0], 'limit'));
  await w.command(decision);
  assert.equal(card(await w.read(), 'deferred').saved, 'started');
  const other = await world(t);
  await other.press('merged', 'next-round', 'Add search');
  const typed = await other.deliver(entry => entry.follow?.round);
  await other.hub.acceptCard({ thread_id: other.id, session: LEAD, kind: 'disposition', id: typed.id, proof: typed.proof, outcome: 'stopped' });
  await assert.rejects(start.start(other.hub, other.id, LEAD, { record: typed.id, proof: typed.proof, title: 'Search', work: 'fix' }), /already stopped/);
});

// Attempt 3, gap 3.
test('an answer to a round 1 question that arrives in round 2 changes nothing', async t => {
  for (const when of ['now', 'after-merge']) {
    const w = await world(t);
    await w.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
    const question = await w.ask({ when });
    const unanswered = await w.ask({ when }, 'unanswered');
    await w.press(question.id, 'answered', 'yes, keep it here');
    const typed = await w.deliver(entry => entry.follow?.card_id === question.id);
    await w.press('merged', 'next-round', 'Add search');
    const choice = await w.deliver(entry => entry.follow?.round);
    await start.start(w.hub, w.id, LEAD, { record: choice.id, proof: choice.proof, title: 'Billing', work: 'fix' });
    const before = await w.read();
    const accept = consent => w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: typed.id, proof: typed.proof, outcome: consent === 'round' ? 'working' : 'stopped', consent });
    await assert.rejects(accept('round'), e => e.status === 409 && /about round 1, which has ended/.test(e.message), when);
    await assert.rejects(w.press(unanswered.id, 'picked', 'Keep it'), when);
    const after = await w.read();
    assert.deepEqual(after.next_round, before.next_round); assert.equal(after._round_choice, undefined);
    assert.equal(named(after, typed.id).consent, undefined);
    await accept('none');
    assert.equal(named(await w.read(), typed.id).outcome, 'stopped', 'the lead can still close it');
  }
});

test('a choice from round 1 the lead still holds starts nothing in round 2', async t => {
  const w = await world(t);
  await w.press('deferred', 'start-saved');
  const old = await w.deliver(entry => entry.follow?.round);
  await w.press('merged', 'next-round', 'Add search');
  const choice = await w.deliver(entry => entry.follow?.round);
  await start.start(w.hub, w.id, LEAD, { record: choice.id, proof: choice.proof, title: 'Search', work: 'fix' });
  await assert.rejects(w.command(old), /has ended, so it starts nothing/);
  assert.equal((await w.read()).round.n, 2);
});

test('a typed request the lead asks about first can still be answered with a round', async t => {
  const w = await world(t);
  await w.press('merged', 'next-round', 'Redesign billing');
  const typed = await w.deliver(entry => entry.follow?.round);
  const question = await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'question', fits: 'Next', question: 'Where?', why: 'Unrelated', leaning: 'leave',
    options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: typed.id, proof: typed.proof, actions: { keep: 'round', leave: 'none' } },
    round: { option: 'keep', when: 'now', title: 'Billing', work: 'plan', summary: 'Redesign billing' } });
  await w.press(question.id, 'picked', 'Keep it');
  const answer = await w.deliver(entry => entry.follow?.card_id === question.id);
  await start.start(w.hub, w.id, LEAD, { record: answer.id, proof: answer.proof, title: 'Billing', work: 'plan' });
  assert.equal((await w.read()).round.title, 'Billing');
});

test('Fix it now on a Check leads to a round when its pull request merged with newer commits', async t => {
  const w = await world(t, { change: thread => { thread.cards.find(c => c.id === 'check').steps[0].agent = 'broken'; } });
  const view = { state: 'OPEN', headRefOid: 'f'.repeat(40) };
  gate.readPrView.mock.mockImplementation(async () => ({ ...view }));
  await w.press('check', 'fix');
  const pressed = await w.deliver(entry => entry.follow?.check_done);
  // What the press tells the lead, before the merge is noticed and after, at either commit.
  const receipt = async evidence => {
    const saved = structuredClone(await w.read()), completion = require('../app/completion-merges.js');
    delete saved._completion_evidence; saved.cards = saved.cards.filter(c => c.kind !== 'merged');
    if (evidence) completion.record(saved, completion.canonical(saved), [{ pr_url: 'https://github.com/example/repo/pull/1', state: 'MERGED', head: evidence }]);
    return require('../app/follow-through.js').publish(saved, saved.sessions[0], { id: 'n', source: 'card', submit_id: 's' }, named(saved, pressed.id), 'press');
  };
  for (const [evidence, words] of [[null, /authorizes a current in-place fix\. If the PR is merged by now/], ['f'.repeat(40), /This Check's pull request is merged/], ['a'.repeat(40), /This Check's pull request is merged/]]) {
    const text = await receipt(evidence);
    assert.match(text, words); assert.match(text, /post the choice question \(Keep going here, Open a new thread, Leave it\) with this receipt, leaning to a round/);
    assert.doesNotMatch(text, /Open a follow-up/);
  }
  const ask = action => w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'keep',
    options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: pressed.id, proof: pressed.proof, actions: { keep: action, leave: 'none' } },
    ...(action === 'round' ? { round: { option: 'keep', when: 'now', title: 'Repair', work: 'fix', summary: 'Fix the broken step' } } : {}) });
  await assert.rejects(ask('fix'), /changed since this check/);
  view.state = 'MERGED';
  await assert.rejects(ask('fix'), /pull request is merged/);
  const question = await ask('round');
  await w.press(question.id, 'picked', 'Keep it');
  const choice = await w.deliver(entry => entry.follow?.card_id === question.id);
  await start.start(w.hub, w.id, LEAD, { record: choice.id, proof: choice.proof, title: 'Repair', work: 'fix' });
  assert.equal((await w.read()).round.title, 'Repair');
});

test('saving a round and then starting another keeps both, by button or in words', async t => {
  for (const words of [false, true]) {
    const w = await world(t);
    const question = await w.ask({ when: 'after-merge' });
    await w.press(question.id, ...(words ? ['answered', 'yes, save it'] : ['picked', 'Keep it']));
    await new Promise(resolve => setTimeout(resolve, 5));
    await w.press('merged', 'next-round', 'Add search');
    if (words) await classify(w, await w.deliver(entry => entry.follow?.card_id === question.id));
    const choice = await w.deliver(entry => entry.follow?.round?.source === 'merged');
    const saved = await w.read();
    assert.equal(saved._round_choice.input, choice.input_id);
    assert.deepEqual([start.nextState(w.hub, saved).title, start.nextState(w.hub, saved).reason], ['Search', 'another round was chosen first; it starts after the next merge']);
    await start.start(w.hub, w.id, LEAD, { record: choice.id, proof: choice.proof, title: 'Add search', work: 'plan' });
    const after = await w.read();
    assert.equal(after.round.title, 'Add search'); assert.equal(after.next_round.title, 'Search');
  }
});

test('a question offers a round only when one is allowed', async t => {
  const open = await world(t, { pr: 'OPEN' });
  await assert.rejects(open.ask({ when: 'now' }), e => e.status === 422 && /must be merged before a round can start now/.test(e.message));
  assert.equal((await open.read()).cards.filter(c => c.question === 'Where?').length, 0);
  await open.ask({ when: 'after-merge' }, 'later');
  const member = await world(t, { change: thread => { thread.package_of = 'parent'; } });
  for (const when of ['now', 'after-merge']) await assert.rejects(member.ask({ when }, when), /package member cannot start a new round/);
});

test('a helper already waiting to start is not launched while a round start is pending', async t => {
  const { retryWaiting } = require('../app/sessions.js');
  const w = await world(t, { change: thread => {
    Object.assign(thread.sessions[1], { live: true, status: 'waiting', pending_start: { role: 'worker' } });
    thread._round_start = { id: 'x' };
  } });
  const lock = t.mock.method(w.hub, 'withThread');
  await retryWaiting(w.hub);
  assert.equal(lock.mock.callCount(), 0);
  await w.edit(saved => { delete saved._round_start; });
  lock.mock.resetCalls();
  await retryWaiting(w.hub);
  assert.ok(lock.mock.callCount() > 0, 'it launches once the start is over');
});

test('a stopped decision gives the list back; a blocked or second round does not take it', async t => {
  const w = await world(t);
  await w.press('deferred', 'start-saved');
  const decision = await w.deliver(entry => entry.follow?.round);
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: decision.id, proof: decision.proof, outcome: 'stopped' });
  assert.equal(card(await w.read(), 'deferred').saved, 'open');
  await w.edit(thread => { start.saveNext(thread, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await w.press((await w.read()).next_round.card, 'removed');
  await w.edit(thread => { thread.sessions[0].live = false; });
  await assert.rejects(w.press('deferred', 'start-saved'), /restart the lead to begin/);
  assert.equal(card(await w.read(), 'deferred').saved, 'open');
});

test('a question that names the list holds it only while its decision is open', async t => {
  const w = await world(t);
  const question = await w.ask({ when: 'now', list: 'deferred' });
  assert.equal(card(await w.read(), 'deferred').saved, 'open');
  await w.press(question.id, 'picked', 'Keep it');
  assert.equal(card(await w.read(), 'deferred').saved, 'starting');
  await w.edit(thread => start.syncChoices(thread));
  assert.equal(card(await w.read(), 'deferred').saved, 'starting', 'still queued for the lead');
  const answer = await w.deliver(entry => entry.follow?.card_id === question.id);
  await w.edit(thread => start.syncChoices(thread));
  assert.equal(card(await w.read(), 'deferred').saved, 'starting', 'open with the lead');
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: answer.id, proof: answer.proof, outcome: 'stopped' });
  assert.equal(card(await w.read(), 'deferred').saved, 'open');
  await w.press('deferred', 'leave-saved');
  await assert.rejects(w.ask({ list: 'deferred' }, 'again'), /saved list was already left/);
});

test('Leave it keeps the list readable and sends nothing; only one of two presses wins', async t => {
  const w = await world(t);
  const results = await Promise.allSettled([w.press('deferred', 'leave-saved'), w.press('deferred', 'start-saved')]);
  assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected']);
  const saved = await w.read();
  assert.equal(card(saved, 'deferred').saved, 'left'); assert.equal(card(saved, 'deferred').bullets.length, 2);
  assert.equal((await w.queue()).length, 0);
});

test('moving an earlier round\'s list makes one thread that is ready while round 2 is open (C4)', async t => {
  const w = await world(t);
  await w.press('merged', 'next-round', 'Add search');
  const decision = await w.deliver(entry => entry.follow?.round);
  await start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: 'Search', work: 'fix' });
  // The hub stops after the thread was made and before the list says so.
  const children = require('../app/follow-up-children.js');
  const first = children.firstEffect;
  const crash = t.mock.method(children, 'firstEffect', async (...args) => { await first(...args); throw Error('stopped'); });
  await assert.rejects(w.press('deferred', 'move-saved'), /stopped/);
  assert.equal(card(await w.read(), 'deferred').saved, 'open');
  crash.mock.restore();
  await w.press('deferred', 'move-saved');
  const repeat = await w.press('deferred', 'move-saved');
  const made = (await w.hub.allThreads()).filter(thread => thread.parent === w.id);
  assert.equal(made.length, 1);
  assert.equal(repeat.thread, made[0].id, 'a repeat after a lost reply returns the same thread');
  await assert.rejects(w.press('deferred', 'leave-saved'), /already moved/);
  assert.deepEqual([made[0].title, made[0].parent_round, made[0].depends_on_parent, made[0].stub], ['Make First round solid', 1, true, true]);
  assert.match(made[0].context, /^Two-part follow-up for plan first\./);
  assert.match(made[0].context, /- Export to a file\n- Sort by date/); assert.match(made[0].context, /wc\/first\/abcdef123456/);
  assert.equal(card(await w.read(), 'deferred').moved_to, made[0].id);
  await w.hub.pollWaiting();
  assert.equal((await w.hub.thread(made[0].id)).ready, true);
  // It names round 1's pull request, before and after round 2 has its own.
  const named = async () => (await w.hub.chat(made[0].id)).thread.parent_pr_url;
  assert.equal(await named(), 'https://github.com/example/repo/pull/1');
  await w.edit(saved => { saved.cards.push({ ...structuredClone(saved.cards.find(c => c.id === 'done')), id: 'done-2', pr_url: 'https://github.com/example/repo/pull/2', head: 'c'.repeat(40), at: '2027-01-01T00:00:00Z', created_at: '2027-01-01T00:00:00Z' }); });
  assert.equal((await w.hub.chat(w.id)).thread.pr_url, 'https://github.com/example/repo/pull/2');
  assert.equal(await named(), 'https://github.com/example/repo/pull/1');
});

test('a thread started from an earlier round\'s Done or Check builds on that round (S8)', async t => {
  const w = await world(t, { change: thread => {
    thread.cards.find(c => c.id === 'check').steps[0].agent = 'broken';
    thread.cards.find(c => c.id === 'done').can_do = ['Use it', 'Share it'];
  } });
  const row = async text => w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'stub', title: text, summary: `More about: ${text}`, depends_on_parent: true, done_row: { card: 'done', text } });
  await w.press('done', 'start-thread', 'Use it');
  await w.press('merged', 'next-round', 'Add search');
  const decision = await w.deliver(entry => entry.follow?.round);
  await start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: 'Search', work: 'fix' });
  await w.edit(saved => { saved.cards.push({ ...structuredClone(saved.cards.find(c => c.id === 'done')), id: 'done-2', can_do: ['Search'], pr_url: 'https://github.com/example/repo/pull/2', head: 'c'.repeat(40), at: '2027-01-01T00:00:00Z', created_at: '2027-01-01T00:00:00Z' }); });

  // Pressed in round 1 and posted now, then pressed now.
  await row('Use it');
  await w.press('done', 'start-thread', 'Share it');
  await row('Share it');
  // Round 1's broken step, through the choice question.
  await w.press('check', 'fix');
  const pressed = await w.deliver(entry => entry.follow?.check_done);
  const open = { title: 'Repair', summary: 'Fix the broken step', depends_on_parent: true };
  const question = await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'question', fits: 'Next', question: 'Where?', why: 'Unrelated', leaning: 'open',
    options: [{ id: 'open', label: 'Open a new thread', consequence: 'Its own thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: pressed.id, proof: pressed.proof, actions: { open: 'follow-up', leave: 'none' } }, follow_up: { option: 'open', open } });
  await w.press(question.id, 'picked', 'Open a new thread');
  const answer = await w.deliver(entry => entry.follow?.card_id === question.id);
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: answer.id, proof: answer.proof, outcome: 'working', action: 'follow-up' });
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'stub', ...open, decision: { record: answer.id, proof: answer.proof } });
  // Asked in round 2, under the choice that began it.
  const apart = { title: 'Apart', summary: 'Something found while adding search', depends_on_parent: true };
  const offer = await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'question', fits: 'Next', question: 'Take this apart?', why: 'Unrelated', leaning: 'open',
    options: [{ id: 'open', label: 'Open a new thread', consequence: 'Its own thread' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: decision.id, proof: decision.proof, actions: { open: 'follow-up', leave: 'none' } }, follow_up: { option: 'open', open: apart } });
  await w.press(offer.id, 'picked', 'Open a new thread');
  const chosen = await w.deliver(entry => entry.follow?.card_id === offer.id);
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: chosen.id, proof: chosen.proof, outcome: 'working', action: 'follow-up' });
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'stub', ...apart, decision: { record: chosen.id, proof: chosen.proof } });
  // Round 2's own Done still ties to round 2.
  await w.press('done-2', 'start-thread', 'Search');
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'stub', title: 'Search', summary: 'More about: Search', depends_on_parent: true, done_row: { card: 'done-2', text: 'Search' } });

  await w.hub.pollWaiting();
  const made = Object.fromEntries((await w.hub.allThreads()).filter(thread => thread.parent === w.id).map(thread => [thread.title, thread]));
  for (const [title, n] of [['Use it', 1], ['Share it', 1], ['Repair', 1], ['Apart', 2], ['Search', 2]]) {
    assert.equal(made[title]?.parent_round, n, title);
    assert.equal((await w.hub.chat(made[title].id)).thread.parent_pr_url, `https://github.com/example/repo/pull/${n}`, title);
    if (n === 1) assert.equal(made[title].ready, true, title);
  }
});

test('every kind of question about a document names its own round\'s plan (S7)', async t => {
  const w = await world(t);
  const base = { thread_id: w.id, session: LEAD, kind: 'question', fits: 'Review', question: 'Split?', why: 'Smaller', leaning: 'yes', doc: 'PLAN.md',
    options: [{ id: 'yes', label: 'Split it off', consequence: 'Its own thread' }, { id: 'no', label: 'Keep it here', consequence: 'No change' }] };
  const plain = await w.hub.acceptCard(base);
  const review = await w.hub.acceptCard({ ...base, review_stub: { type: 'split', option: 'yes', stub: { title: 'Export', summary: 'Export results', depends_on_parent: true } } });
  const plans = async () => { const { cards } = await w.hub.chat(w.id); return [plain.id, review.id].map(id => cards.find(c => c.id === id).doc_slug); };
  assert.deepEqual(await plans(), ['first', 'first']);
  await w.press('merged', 'next-round', 'Add search');
  const decision = await w.deliver(entry => entry.follow?.round);
  await start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: 'Search', work: 'fix' });
  await w.edit(saved => { saved.slug = 'second'; });
  assert.deepEqual(await plans(), ['first', 'first']);
});

test('chat, Archive and export name the saved round and list, and the raw record stays private', async t => {
  const w = await world(t);
  await w.edit(thread => { start.saveNext(thread, { title: 'Next', work: 'fix', summary: 'Work' }); });
  const { handoff, archive } = { handoff: require('../app/handoff.js'), archive: require('../app/archive-confirmed.js') };
  let saved = await w.read();
  assert.match(handoff.exportReason(w.hub, saved), /still open/);
  const warned = archive.warnings(saved);
  assert.ok(warned.includes('The next round "Next" is saved; it will not start while archived.'));
  assert.ok(warned.includes('A saved list of 2 things is still open; it will not start while archived.'));
  await w.press('deferred', 'leave-saved');
  assert.match(handoff.exportReason(w.hub, await w.read()), /next round "Next" is saved/);
  const chat = await w.hub.chat(w.id);
  assert.deepEqual(Object.keys(chat.thread.next_round).sort(), ['card', 'reason', 'removable', 'state', 'title', 'work']);
  assert.equal(chat.thread.round_start.allowed, true);
  const { listThreads } = require('../app/routes.js');
  assert.equal((await listThreads(w.hub)).find(row => row.id === w.id).next_round, undefined);
});

test('a mockup question still open when the next round starts takes no answer afterwards', async t => {
  const w = await world(t, { change: saved => {
    const question = saved.cards.find(c => c.id === 'question');
    for (const key of ['answered_action', 'answered_value', 'answered_at']) delete question[key];
    question.answered = false; saved.gallery.agreements = {};
  } });
  await w.press('merged', 'next-round', 'Add filters');
  const record = await w.deliver(entry => entry.follow?.card_id === 'merged');
  await start.start(w.hub, w.id, LEAD, { record: record.id, proof: record.proof, title: 'Search', work: 'plan' });
  const before = await w.read();
  assert.equal(before.round.n, 2);
  assert.ok(card(before, 'question').retracted_at);
  await assert.rejects(w.press('question', 'picked', 'Approve'), e => e.status >= 400 && e.status < 500);
  await assert.rejects(w.press('question', 'answered', 'Looks good'), e => e.status >= 400 && e.status < 500);
  await w.edit(saved => { saved.slug = 'second'; }); // once the lead has begun round 2's plan
  await assert.rejects(w.hub.gallery({ thread_id: w.id, session: LEAD, op: 'agree', question_id: 'question', decision: 'D1', message_id: 'card:question' }), e => e.status === 409 && /withdrawn/.test(e.message));
  const after = await w.read();
  assert.deepEqual(after.gallery.agreements, {}); assert.equal(after.gallery.current, null);
  assert.equal(card(after, 'question').answered_action, undefined);
});

// ---- End to end: a real hub, a real machine service and real repositories -------------------------

const { execFile, execFileSync } = require('node:child_process');
const gitIn = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
async function eventually(read, what, ms = 20000) {
  const end = Date.now() + ms;
  while (Date.now() < end) { const value = await read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 30)); }
  assert.fail(what);
}

// A live lead whose round 1 pull request was squash-merged. `gh` answers from a file.
// A branch beside main, with a commit of its own.
function pushBranch(repo, name) {
  gitIn(repo, 'checkout', '-qb', name);
  require('node:fs').writeFileSync(path.join(repo, `${name}-only`), `${name}\n`);
  gitIn(repo, 'add', '.'); gitIn(repo, 'commit', '-qm', name); gitIn(repo, 'push', '-q', 'origin', name);
  gitIn(repo, 'checkout', '-q', 'main');
}
function nameBaseInLead(bin, base) {
  const fs = require('node:fs'), file = path.join(bin, 'codex'), script = fs.readFileSync(file, 'utf8');
  const call = "title: 'Search filters', work: 'plan'";
  assert.ok(script.includes(call), 'the scripted lead no longer calls the round tool this way');
  fs.writeFileSync(file, script.replace(call, `${call}, base: ${JSON.stringify(base)}`));
}
async function shipped(t, { native = false, state = 'MERGED', dev = false, on = 'main', leadBase } = {}) {
  const { setupRealMachine } = require('./helpers/real-machine');
  const { api, thread: makeThread } = require('./helpers/app');
  const fsp = require('node:fs/promises');
  const { onto } = require('./helpers/finished-round');
  const context = await setupRealMachine({ machineOptions: native ? ({ project }) => ({ nativePilotProject: project, nativeRequired: true, nativePilotDocuments: '@thread', nativePilotChildren: true, nativePilotPlanning: true }) : undefined, async beforeViewerStart({ project, root }) {
    await fsp.writeFile(path.join(root, 'bin', 'gh'), `#!/bin/sh\ncat '${root}/pr.json'\n`, { mode: 0o755 });
    if (dev) pushBranch(project, 'dev');
    if (!native) return;
    require('../../test-support/native-planning')(t, path.join(root, 'bin'));
    if (leadBase) nameBaseInLead(path.join(root, 'bin'), leadBase);
  } });
  t.after(async () => {
    try { for (const { launch } of context.instance.nativeOwners.owners.values()) await eventually(() => context.instance.nativeOwners.stop(launch), 'the native lead never stopped'); }
    finally { await context.close(); }
  });
  context.instance.config.hub_url = context.server.url;
  const made = await makeThread(context, { project: context.project, cli: native ? 'codex' : 'claude', ...(on === 'main' ? {} : { base_choice: { primary: on } }) });
  assert.ok(made.id, JSON.stringify(made));
  const f = { context, id: made.id, lead: made.sessions[0].name, worktree: made.sessions[0].worktree, branch: made.sessions[0].branch };
  await eventually(() => context.instance.sessions[f.lead]?.status === 'ready', 'the lead never became ready');
  f.git = (...args) => gitIn(f.worktree, ...args);
  f.session = () => context.instance.sessions[f.lead];
  const file = path.join(context.state, 'threads', `${f.id}.json`);
  f.read = async () => JSON.parse(await fsp.readFile(file, 'utf8'));
  f.api = (route, options) => api(context, `/threads/${f.id}${route}`, options);
  f.pr = (value, head) => fsp.writeFile(path.join(context.root, 'pr.json'), JSON.stringify({ state: value, headRefOid: head, headRefName: f.branch, baseRefName: on }));
  // Round 1's plan and work, on its own branch and then squashed onto main.
  await fsp.mkdir(path.join(f.worktree, 'docs/plans/first'), { recursive: true });
  await fsp.writeFile(path.join(f.worktree, 'docs/plans/first/IDEA.md'), 'Round one\n');
  await fsp.writeFile(path.join(f.worktree, 'shipped'), 'round one\n');
  f.git('add', '.'); f.git('commit', '-qm', 'round one'); f.git('push', '-q', 'origin', f.branch);
  f.head = f.git('rev-parse', 'HEAD');
  gitIn(context.project, 'checkout', '-q', on);
  gitIn(context.project, 'merge', '-q', '--squash', f.branch); gitIn(context.project, 'commit', '-qm', 'Round one (#1)'); gitIn(context.project, 'push', '-q', 'origin', on);
  f.base = gitIn(context.project, 'rev-parse', on);
  gitIn(context.project, 'checkout', '-q', 'main');
  await f.pr(state, f.head);
  const facts = beforeRound2();
  const thread = await f.read();
  onto(thread, JSON.parse(JSON.stringify(facts).replaceAll('a'.repeat(40), f.head).replaceAll(facts.branch, f.branch)));
  if (state !== 'MERGED') {
    for (const key of ['_completion_evidence', 'merge_noticed_url', 'merge_noticed_at']) delete thread[key];
    thread.cards = thread.cards.filter(c => c.kind !== 'merged'); thread.last_status = 'done';
  }
  await fsp.writeFile(file, JSON.stringify(thread, null, 2));
  return f;
}
const press = (f, text) => f.api('/cards/merged/press', { method: 'POST', body: { action: 'next-round', value: text } });

test('C1: a lost reply and a repeated command start one round, and the same lead commits and pushes on it', { timeout: 90000 }, async t => {
  const f = await shipped(t);
  const machineRound = require('../../machine/lib/thread-round.js'), real = machineRound.startRound;
  let calls = 0;
  t.mock.method(machineRound, 'startRound', async (...args) => {
    const answer = await real(...args);
    if (++calls === 1) { assert.equal(answer.outcome, 'finished'); throw Object.assign(new Error('the reply was lost'), { status: 502 }); }
    return answer;
  });
  const pressed = await press(f, 'Add search filters');
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  const record = await eventually(async () => (await f.read()).follow_through?.find(r => r.card_id === 'merged' && r.proof), 'the decision never reached the lead');
  const wc = (...args) => new Promise(resolve => execFile(process.execPath, [require.resolve('../app/wc.js'), ...args], { cwd: f.worktree, encoding: 'utf8',
    env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: f.session().token, WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${f.context.machine.port}`, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_REPOS: '' } },
  (error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
  const command = ['round', 'start', '--record', record.id, '--proof', record.proof, '--title', 'Search filters', '--work', 'plan'];
  const first = await wc(...command);
  assert.notEqual(first.code, 0); assert.match(first.stderr + first.stdout, /run the same command again/);
  assert.equal((await f.read()).cards.filter(c => c.kind === 'round').length, 0);
  const second = await wc(...command);
  assert.equal(second.code, 0, second.stderr);
  const again = await wc(...command);
  assert.equal(again.code, 0, again.stderr);
  assert.equal(calls, 2, 'a finished start is answered from its record');
  const saved = await f.read();
  assert.equal(saved.cards.filter(c => c.kind === 'round').length, 1);
  assert.equal(saved.round.n, 2);
  const branch = saved.branch;
  assert.match(branch, new RegExp(`^wc/search-filters-r2/${f.id}$`));
  assert.equal(f.git('branch', '--show-current'), branch);
  assert.equal(f.git('rev-parse', 'HEAD'), f.base);
  assert.equal(f.session().branch, branch);
  assert.deepEqual(saved.sessions.filter(s => s.role === 'lead').map(s => [s.name, s.live, s.branch]), [[f.lead, true, branch]]);
  require('node:fs').writeFileSync(path.join(f.worktree, 'filters'), 'round two\n');
  const commit = await wc('git', 'commit', '--paths', 'filters', '-m', 'Add filters');
  assert.equal(JSON.parse(commit.stdout).ok, true, commit.stderr + commit.stdout);
  const push = await wc('git', 'push', '-u', 'origin', `HEAD:${branch}`);
  assert.equal(JSON.parse(push.stdout).ok, true, push.stderr + push.stdout);
  assert.equal(f.git('ls-remote', 'origin', `refs/heads/${branch}`).split('\t')[0], f.git('rev-parse', 'HEAD'));
  assert.equal(f.git('ls-remote', 'origin', `refs/heads/${f.branch}`).split('\t')[0], f.head, 'round 1 keeps its own branch');
});

test('C2: a native lead already running starts the round with its own tool and writes the new idea', { timeout: 90000 }, async t => {
  const f = await shipped(t, { native: true });
  const marker = name => path.join(f.context.root, 'bin', name), fs = require('node:fs');
  assert.equal(f.session().transport, 'native');
  const owner = f.context.instance.nativeOwners.owners.get(f.lead);
  fs.writeFileSync(marker('next-idea'), '---\nslug: second\nstatus: draft\n---\n\nSearch filters.\n');
  const pressed = await press(f, 'Add search filters');
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  await eventually(() => {
    if (fs.existsSync(marker('refused-why'))) assert.fail(`the lead's ${fs.readFileSync(marker('refused'), 'utf8')} call was refused: ${fs.readFileSync(marker('refused-why'), 'utf8')}`);
    return fs.existsSync(marker('document'));
  }, 'the new idea was never saved', 40000);
  const saved = await f.read();
  assert.equal(saved.round.n, 2);
  assert.equal(saved.cards.filter(c => c.kind === 'round').length, 1);
  assert.equal(f.git('branch', '--show-current'), saved.branch);
  assert.equal(f.git('show', 'HEAD:docs/plans/second/IDEA.md').includes('Search filters.'), true);
  assert.equal(f.git('rev-parse', 'HEAD~1'), f.base);
  assert.equal(f.context.instance.nativeOwners.owners.get(f.lead), owner, 'the same lead process is still running');
  assert.equal(saved.sessions.filter(s => s.role === 'lead').length, 1);
});

test('C3: a pull request that merges while a helper works starts the saved round once the helper ends', { timeout: 90000 }, async t => {
  // The hub runs in this process so the test can fire its minute timer; the machine and its repository are real.
  const f = await shipped(t, { state: 'OPEN' });
  await f.context.server.stop();
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: f.context.state, codeVersion: f.context.instance.version });
  await hub.init();
  t.after(() => hub.close());
  t.mock.method(gate, 'readPrView', async () => JSON.parse(require('node:fs').readFileSync(path.join(f.context.root, 'pr.json'), 'utf8')));
  const tick = async () => { await hub.pollMerged(); await start.sweep(hub); };
  const edit = fn => hub.withThread(f.id, async () => { const saved = await hub.thread(f.id); fn(saved); await hub.save(saved); });
  const helper = `wc-${f.id}-worker`;
  await edit(saved => {
    saved.sessions.push({ ...saved.sessions[1], name: helper, role: 'worker', started_by: f.lead, status: 'ready', live: true });
  });
  // The user accepts the lead's question, which saves the next round.
  const thread = await hub.thread(f.id);
  thread.follow_through = [{ id: 'request', kind: 'chat', text: 'Filters too', input_id: 'input', at: '2026-01-01T12:00:00Z', lead: f.lead, submit_id: 's', proof: 'proof', state: 'confirmed', budget: 1, waits: [], receipts: ['proof'] }];
  await hub.withThread(f.id, () => hub.save(thread));
  const question = await hub.acceptCard({ thread_id: f.id, session: f.lead, kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'keep',
    options: [{ id: 'keep', label: 'Save it as the next round', consequence: 'Starts after the merge' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: 'request', proof: 'proof', actions: { keep: 'round', leave: 'none' } },
    round: { option: 'keep', when: 'after-merge', title: 'Search filters', work: 'plan', summary: 'Filters' } });
  await hub.press(f.id, question.id, { action: 'picked', value: 'Save it as the next round' });
  assert.equal((await hub.thread(f.id)).next_round.title, 'Search filters');
  const decision = async () => {
    const saved = await hub.thread(f.id);
    return [...(saved.follow_through || []), ...(saved.sessions[0].queue || []).map(entry => entry.follow).filter(Boolean)].filter(r => r.round?.source === 'next_round');
  };
  await f.pr('MERGED', f.head);
  await tick(); await tick();
  assert.equal((await decision()).length, 0, 'a working helper holds the round');
  assert.match(start.nextState(hub, await hub.thread(f.id)).reason || '', /helper|working/);
  await edit(saved => { Object.assign(saved.sessions.find(s => s.name === helper), { status: 'stopped', live: false }); });
  await tick(); await tick();
  await tick();
  assert.equal((await decision()).length, 1, 'the lead is told once');
  // The stand-in terminal confirms no second message, so the queued one is handed over here.
  const record = await handOver(edit, entry => entry.follow?.round?.source === 'next_round');
  await start.start(hub, f.id, f.lead, { record: record.id, proof: record.proof, title: 'Search filters', work: 'plan' });
  await tick();
  const saved = await hub.thread(f.id);
  assert.deepEqual(saved.cards.filter(c => c.kind === 'round').map(c => [c.n, c.title]), [[2, 'Search filters']]);
  assert.equal(saved.next_round, undefined);
  assert.equal(f.git('branch', '--show-current'), saved.branch);
  assert.equal((await decision()).length, 1);
});

// ---- The base a new round starts from (starting-branch S1, S5) -------------------------------------

// Pushes one more commit from elsewhere, so the thread's own copy of the branch is out of date.
function advance(f, branch, origin = 'origin.git') {
  const dir = path.join(makeTempSync('round-advance-'), 'clone');
  execFileSync('git', ['clone', '-q', '--branch', branch, path.join(f.context.root, origin), dir], { stdio: 'ignore' });
  require('node:fs').writeFileSync(path.join(dir, `later-${branch}`), 'later\n');
  gitIn(dir, 'add', '.');
  gitIn(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.test', 'commit', '-qm', 'later');
  gitIn(dir, 'push', '-q', 'origin', branch);
  return gitIn(dir, 'rev-parse', 'HEAD');
}
const cli = f => (...args) => new Promise(resolve => execFile(process.execPath, [require.resolve('../app/wc.js'), ...args], { cwd: f.worktree, encoding: 'utf8',
  env: { ...process.env, WHEELCHAIR_SESSION_TOKEN: f.session().token, WHEELCHAIR_MACHINE_ORIGIN: `http://127.0.0.1:${f.context.machine.port}`, WHEELCHAIR_MACHINE_URL: '', WHEELCHAIR_REPOS: '' } },
(error, stdout, stderr) => resolve({ code: error ? error.code : 0, stdout, stderr })));
const roundCommand = (record, ...extra) => ['round', 'start', '--record', record.id, '--proof', record.proof, '--title', 'Search filters', '--work', 'plan', ...extra];
async function typedDecision(f) {
  const pressed = await press(f, 'Add search filters');
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  return eventually(async () => (await f.read()).follow_through?.find(r => r.card_id === 'merged' && r.proof), 'the decision never reached the lead');
}
const untouched = async f => {
  const saved = await f.read();
  assert.equal(f.git('branch', '--show-current'), f.branch);
  assert.equal(f.git('rev-parse', 'HEAD'), f.head);
  assert.equal(saved._round_start, undefined);
  assert.equal(saved.cards.filter(c => c.kind === 'round').length, 0);
};

test('S1: a dev thread starts round 2 at the freshly fetched dev', { timeout: 90000 }, async t => {
  const f = await shipped(t, { dev: true, on: 'dev' });
  const tip = advance(f, 'dev');
  const record = await typedDecision(f);
  const started = await cli(f)(...roundCommand(record));
  assert.equal(started.code, 0, started.stderr);
  assert.equal(f.git('rev-parse', 'HEAD'), tip);
  const saved = await f.read();
  assert.deepEqual([saved.default_branch, saved.base_branch, saved.rounds[0].bases], ['dev', 'dev', { primary: 'dev' }]);
});

test('S5: a missing base and an out-of-date machine refuse before the checkout moves', { timeout: 90000 }, async t => {
  const gone = await shipped(t, { dev: true, on: 'dev' });
  const record = await typedDecision(gone);
  gitIn(gone.context.project, 'push', '-q', 'origin', ':dev');
  const refused = await cli(gone)(...roundCommand(record));
  assert.notEqual(refused.code, 0);
  assert.match(refused.stderr, /dev no longer exists on GitHub\. Pick another branch or create it again\./);
  await untouched(gone);
  assert.equal((await gone.read()).default_branch, 'dev', 'no other branch is taken');

  const old = await shipped(t);
  const decision = await typedDecision(old);
  old.context.instance.version = 'an-older-commit';
  const outdated = await cli(old)(...roundCommand(decision));
  assert.notEqual(outdated.code, 0);
  assert.match(outdated.stderr, /this machine needs updating/);
  await untouched(old);
});

test('S1: --base from wc.js changes the checkout and the saved base', { timeout: 90000 }, async t => {
  const f = await shipped(t, { dev: true });
  const record = await typedDecision(f);
  const tip = advance(f, 'dev');
  const started = await cli(f)(...roundCommand(record, '--base', 'dev'));
  assert.equal(started.code, 0, started.stderr);
  assert.equal(f.git('rev-parse', 'HEAD'), tip);
  const saved = await f.read();
  assert.deepEqual([saved.default_branch, saved.base_branch, saved.rounds[0].bases], ['dev', 'dev', { primary: 'main' }]);
  assert.equal(f.session().default_branch, 'dev');
});

test('C4: a lost reply, then the same decision with another base, is refused and dev stays', { timeout: 90000 }, async t => {
  const f = await shipped(t, { dev: true });
  const machineRound = require('../../machine/lib/thread-round.js'), real = machineRound.startRound;
  let calls = 0;
  t.mock.method(machineRound, 'startRound', async (...args) => {
    const answer = await real(...args);
    if (++calls === 1) throw Object.assign(new Error('the reply was lost'), { status: 502 });
    return answer;
  });
  const record = await typedDecision(f), wc = cli(f);
  const tip = gitIn(f.context.project, 'rev-parse', 'dev');
  const lost = await wc(...roundCommand(record, '--base', 'dev'));
  assert.notEqual(lost.code, 0); assert.match(lost.stderr, /run the same command again/);
  const changed = async () => {
    const other = await wc(...roundCommand(record, '--base', 'main'));
    assert.notEqual(other.code, 0); assert.match(other.stderr, /already began a different round scope/);
    assert.equal(f.git('rev-parse', 'HEAD'), tip);
  };
  await changed();
  assert.deepEqual((await f.read())._round_start.bases, { primary: 'dev' });
  const again = await wc(...roundCommand(record, '--base', 'dev'));
  assert.equal(again.code, 0, again.stderr);
  await changed();
  assert.equal((await f.read()).default_branch, 'dev');
});

// The lead's idea document is written on the new branch, cut from each member's `tip`.
async function nativeRound(f, members) {
  const fs = require('node:fs'), marker = name => path.join(f.context.root, 'bin', name);
  fs.writeFileSync(marker('next-idea'), '---\nslug: second\nstatus: draft\n---\n\nSearch filters.\n');
  const pressed = await press(f, 'Add search filters');
  assert.equal(pressed.status, 202, JSON.stringify(pressed.body));
  await eventually(() => {
    if (fs.existsSync(marker('refused-why'))) assert.fail(`the lead's ${fs.readFileSync(marker('refused'), 'utf8')} call was refused: ${fs.readFileSync(marker('refused-why'), 'utf8')}`);
    return fs.existsSync(marker('document'));
  }, 'the new idea was never saved', 40000);
  assert.match(gitIn(members[0].worktree, 'show', 'HEAD:docs/plans/second/IDEA.md'), /Search filters\./);
  assert.equal(gitIn(members[0].worktree, 'rev-parse', 'HEAD~1'), members[0].tip);
  for (const member of members.slice(1)) assert.equal(gitIn(member.worktree, 'rev-parse', 'HEAD'), member.tip);
}

test('S1: base through wheelchair_round changes the checkout and saved base, and the live native lead still writes its plan', { timeout: 90000 }, async t => {
  const f = await shipped(t, { native: true, dev: true, leadBase: ['dev'] });
  await nativeRound(f, [{ worktree: f.worktree, tip: gitIn(f.context.project, 'rev-parse', 'dev') }]);
  const saved = await f.read();
  assert.deepEqual([saved.default_branch, saved.base_branch], ['dev', 'dev']);
  assert.equal(f.session().default_branch, 'dev');
});

// Two repositories, round 1 squash-merged in both. `dev` is in both, `release` only in `other`.
async function shippedMulti(t, { native = false, leadBase } = {}) {
  const { setupRealMachine } = require('./helpers/real-machine');
  const { api, thread: makeThread } = require('./helpers/app');
  const fsp = require('node:fs/promises');
  const { onto } = require('./helpers/finished-round');
  const context = await setupRealMachine({ machineOptions: native ? ({ project }) => ({ nativePilotProject: project, nativeRequired: true, nativePilotDocuments: '@thread', nativePilotChildren: true, nativePilotPlanning: true }) : undefined, async beforeViewerStart({ project, root }) {
    await fsp.writeFile(path.join(root, 'bin', 'gh'), `#!/bin/sh\ncase "$*" in *example/other/*) cat '${root}/other.json' ;; *) cat '${root}/pr.json' ;; esac\n`, { mode: 0o755 });
    if (!native) return;
    require('../../test-support/native-planning')(t, path.join(root, 'bin'));
    if (leadBase) nameBaseInLead(path.join(root, 'bin'), leadBase);
  } });
  t.after(async () => {
    try { for (const { launch } of context.instance.nativeOwners.owners.values()) await eventually(() => context.instance.nativeOwners.stop(launch), 'the native lead never stopped'); }
    finally { await context.close(); }
  });
  context.instance.config.hub_url = context.server.url;
  const project = await require('../../test-support/native-planning').group(context, 'hub');
  const repos = { main: context.project, other: path.join(context.root, 'other') };
  gitIn(repos.other, 'config', 'user.name', 'Test'); gitIn(repos.other, 'config', 'user.email', 'test@example.test');
  pushBranch(repos.main, 'dev'); pushBranch(repos.other, 'dev'); pushBranch(repos.other, 'release');
  const made = await makeThread(context, { project, cli: native ? 'codex' : 'claude' });
  assert.ok(made.id, JSON.stringify(made));
  const f = { context, id: made.id, lead: made.sessions[0].name, repos, heads: {} };
  await eventually(() => context.instance.sessions[f.lead]?.status === 'ready', 'the lead never became ready');
  f.session = () => context.instance.sessions[f.lead];
  f.branch = f.session().branch;
  f.members = Object.fromEntries(Object.keys(repos).map(alias => [alias, f.session().repos[alias].worktree]));
  const file = path.join(context.state, 'threads', `${f.id}.json`);
  f.read = async () => JSON.parse(await fsp.readFile(file, 'utf8'));
  f.api = (route, options) => api(context, `/threads/${f.id}${route}`, options);
  for (const [alias, repo] of Object.entries(repos)) {
    const worktree = f.members[alias];
    await fsp.mkdir(path.join(worktree, 'docs/plans/first'), { recursive: true });
    await fsp.writeFile(path.join(worktree, 'docs/plans/first/IDEA.md'), 'Round one\n');
    gitIn(worktree, 'add', '.'); gitIn(worktree, 'commit', '-qm', 'round one'); gitIn(worktree, 'push', '-q', 'origin', f.branch);
    f.heads[alias] = gitIn(worktree, 'rev-parse', 'HEAD');
    gitIn(repo, 'merge', '-q', '--squash', `origin/${f.branch}`); gitIn(repo, 'commit', '-qm', 'Round one'); gitIn(repo, 'push', '-q', 'origin', 'main');
  }
  for (const [alias, name] of [['main', 'pr.json'], ['other', 'other.json']]) {
    await fsp.writeFile(path.join(context.root, name), JSON.stringify({ state: 'MERGED', headRefOid: f.heads[alias], headRefName: f.branch, baseRefName: 'main' }));
  }
  const facts = beforeRound2({ multiRepo: true });
  const thread = await f.read();
  onto(thread, JSON.parse(JSON.stringify(facts).replaceAll('a'.repeat(40), f.heads.main).replaceAll('b'.repeat(40), f.heads.other)
    .replaceAll('"repo":"primary"', '"repo":"main"').replaceAll('"primary":', '"main":').replaceAll(facts.branch, f.branch)));
  await fsp.writeFile(file, JSON.stringify(thread, null, 2));
  return f;
}

test('S1: in a multi-repository thread the live native lead writes its plan after a round starts on other bases', { timeout: 120000 }, async t => {
  const f = await shippedMulti(t, { native: true, leadBase: ['main:dev', 'other:dev'] });
  await nativeRound(f, ['main', 'other'].map(alias => ({ worktree: f.members[alias], tip: gitIn(f.repos[alias], 'rev-parse', 'dev') })));
  const saved = await f.read();
  assert.deepEqual(saved.multi_repo.repos.map(r => [r.alias, r.default_branch, r.base_branch]), [['main', 'dev', 'dev'], ['other', 'dev', 'dev']]);
});

// The hub runs in this process over the real machine and its repositories.
async function hubHere(t, f) {
  await f.context.server.stop();
  const { Hub } = require('../app/hub.js');
  const hub = new Hub({ stateDir: f.context.state, codeVersion: f.context.instance.version });
  await hub.init();
  t.after(() => hub.close());
  t.mock.method(gate, 'readPrView', async url => JSON.parse(require('node:fs').readFileSync(path.join(f.context.root, url.includes('/other/') ? 'other.json' : 'pr.json'), 'utf8')));
  return hub;
}
// The lead's question offering a round, asked about an earlier request, and the user's Keep it.
async function offerRound(hub, f, round) {
  await hub.withThread(f.id, async () => {
    const thread = await hub.thread(f.id);
    thread.follow_through = [{ id: 'request', kind: 'chat', text: 'Filters too', input_id: 'input', at: '2026-01-01T12:00:00Z', lead: f.lead, submit_id: 's', proof: 'proof', state: 'confirmed', budget: 1, waits: [], receipts: ['proof'] }];
    await hub.save(thread);
  });
  const question = await hub.acceptCard({ thread_id: f.id, session: f.lead, kind: 'question', fits: 'Next', question: 'Where?', why: 'Close', leaning: 'keep',
    options: [{ id: 'keep', label: 'Keep it', consequence: 'Same thread.' }, { id: 'leave', label: 'Leave it', consequence: 'Nothing' }],
    consent: { record: 'request', proof: 'proof', actions: { keep: 'round', leave: 'none' } },
    round: { option: 'keep', title: 'Search filters', work: 'plan', summary: 'Filters', ...round } });
  await hub.press(f.id, question.id, { action: 'picked', value: 'Keep it' });
  return question;
}

test('S5: of two frozen bases only the missing one may be replaced, and the other is kept', { timeout: 120000 }, async t => {
  const f = await shippedMulti(t);
  const hub = await hubHere(t, f);
  const question = await offerRound(hub, f, { when: 'now', base: ['main:dev', 'other:gone'] });
  const record = await eventually(async () => (await hub.thread(f.id)).follow_through?.find(r => r.card_id === question.id && r.proof), 'the decision never reached the lead');
  const run = base => start.start(hub, f.id, f.lead, { record: record.id, proof: record.proof, title: 'Search filters', work: 'plan', ...(base ? { base } : {}) });
  await assert.rejects(run(['other:release']), /approved a different round scope/, 'nothing was reported missing yet');
  await assert.rejects(run(), error => error.status === 422 && /^other: gone no longer exists on GitHub\./.test(error.message));
  for (const worktree of Object.values(f.members)) assert.equal(gitIn(worktree, 'branch', '--show-current'), f.branch);
  await assert.rejects(run(['main:main', 'other:release']), /approved a different round scope/);
  await run(['other:release']);
  assert.equal(gitIn(f.members.main, 'rev-parse', 'HEAD'), gitIn(f.repos.main, 'rev-parse', 'dev'));
  assert.equal(gitIn(f.members.other, 'rev-parse', 'HEAD'), gitIn(f.repos.other, 'rev-parse', 'release'));
  const saved = await hub.thread(f.id);
  assert.deepEqual(saved.multi_repo.repos.map(r => r.default_branch), ['dev', 'release']);
  assert.equal(f.session().repos.other.default_branch, 'release');
});

test('S1: a round saved for after the merge shows dev, tells a replacement lead, and starts there with no --base', { timeout: 90000 }, async t => {
  const f = await shipped(t, { state: 'OPEN', dev: true });
  const hub = await hubHere(t, f);
  const edit = fn => hub.withThread(f.id, async () => { const saved = await hub.thread(f.id); fn(saved); await hub.save(saved); });
  const question = await offerRound(hub, f, { when: 'after-merge', base: ['dev'] });
  const asked = await hub.thread(f.id);
  assert.equal(asked.cards.find(c => c.id === question.id).options[0].consequence, 'Same thread. Starts from `dev`.');
  assert.deepEqual(asked.next_round.base, ['dev']);
  assert.deepEqual((await hub.chat(f.id)).thread.next_round.base, ['dev']);
  const tip = advance(f, 'dev');
  await f.pr('MERGED', f.head);
  for (let i = 0; i < 3; i++) { await hub.pollMerged(); await start.sweep(hub); }
  const record = await handOver(edit, entry => entry.follow?.round?.source === 'next_round');
  // A replacement lead is told from the saved decision.
  const told = require('../app/follow-through-consent.js').roundInstructions(await hub.thread(f.id), record);
  assert.match(told, /round start .* --base 'dev'/);
  await start.start(hub, f.id, f.lead, { record: record.id, proof: record.proof, title: 'Search filters', work: 'plan' });
  assert.equal(f.git('rev-parse', 'HEAD'), tip);
  assert.equal((await hub.thread(f.id)).default_branch, 'dev');
});

test('S1: a base other than the frozen one is refused', async t => {
  const w = await world(t);
  const question = await w.ask({ when: 'now', base: ['dev'] });
  await w.press(question.id, 'picked', 'Keep it');
  const record = await w.deliver(entry => entry.follow?.card_id === question.id);
  const run = base => start.start(w.hub, w.id, LEAD, { record: record.id, proof: record.proof, title: 'Search', work: 'plan', base });
  await assert.rejects(run(['release']), error => error.status === 422 && /approved a different round scope/.test(error.message));
  assert.equal(w.starts.length, 0);
  await run(['dev']);
  assert.deepEqual(w.starts[0].bases, { primary: 'dev' });
});

test('S1: a follow-up of round 1 keeps its base after a later round moves', async t => {
  const threads = require('../app/threads.js');
  for (const multiRepo of [false, true]) for (const legacy of [false, true]) {
    const w = await world(t, { multiRepo, change: thread => {
      const main = { default_branch: 'main', repository_default: 'trunk' };
      Object.assign(thread, main);
      if (multiRepo) Object.assign(thread, { project: 'multi:group', multi_repo: { id: 'group', primary: 'primary', repos: [{ alias: 'primary', path: '/a', ...main }, { alias: 'other', path: '/b', ...main }] } });
    } });
    const bases = multiRepo ? ['primary:dev', 'other:dev'] : ['dev'];
    const next = async (id, base) => {
      const question = await w.ask({ when: 'now', ...(base ? { base } : {}) }, id);
      await w.press(question.id, 'picked', 'Keep it');
      const record = await w.deliver(entry => entry.follow?.card_id === question.id);
      await start.start(w.hub, w.id, LEAD, { record: record.id, proof: record.proof, title: 'Search', work: 'plan' });
    };
    if (legacy) {
      // Round 1 finished before rounds saved their bases.
      await next('second');
      await w.edit(saved => {
        delete saved.rounds[0].bases;
        const done = structuredClone(saved.cards.find(c => c.id === 'done'));
        saved.cards.push({ ...done, id: 'done-2', at: new Date().toISOString(), created_at: new Date().toISOString() });
      });
      await next('third', bases);
    } else await next('second', bases);
    const parent = await w.read();
    assert.equal(parent.default_branch, 'dev');
    for (const copied of [false, true]) {
      const stale = copied ? { default_branch: 'dev', base_branch: 'dev' } : {};
      const child = Object.assign(threads.emptyThread({ project: parent.project, machine: 'hub' }), { parent: w.id, depends_on_parent: true, parent_round: 1, stub: true, ...stale },
        multiRepo ? { multi_repo: { ...parent.multi_repo, repos: parent.multi_repo.repos.map(({ alias, path }) => ({ alias, path, ...stale })) } } : {});
      await threads.resolveThreadBases(w.hub, child);
      assert.deepEqual(multiRepo ? child.multi_repo.repos.map(r => r.default_branch) : [child.default_branch], multiRepo ? ['main', 'main'] : ['main'], JSON.stringify({ multiRepo, legacy, copied }));
    }
  }
});
