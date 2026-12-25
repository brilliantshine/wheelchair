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
  // Passing work refuses the start, not the choice; a missing lead is named.
  assert.deepEqual(start.publicState(hub, busy), { allowed: true, reason: null });
  assert.match(start.refusal(hub, busy), /agent is still working/);
  busy.sessions[0].live = false;
  assert.deepEqual(start.publicState(hub, busy), { allowed: true, reason: null, restart: 'restart the lead to begin' });
  busy._round_start = { id: 'x' };
  assert.deepEqual(start.publicState(hub, busy), { allowed: false, reason: 'a new round is starting' });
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

// ---- The saved next round and the saved lists, through the hub's own presses and cards ----

const LEAD = 'wc-abcdef123456-lead';
// A real hub over a finished round 1. `pr` is what GitHub says about its pull request.
async function world(t, { pr = 'MERGED', change = () => {}, stateDir = path.join(makeTempSync('round-next-'), 'state') } = {}) {
  const { Hub } = require('../app/hub.js');
  const w = { pr, starts: [], hubs: [] };
  t.mock.method(gate, 'readPrView', async () => ({ state: w.pr, headRefOid: 'a'.repeat(40) }));
  w.open = async () => {
    const hub = new Hub({ stateDir, codeVersion: '' }); await hub.state.init();
    w.hubs.push(hub); w.hub = hub;
    hub.call = async (machine, route, method, body) => {
      if (route === '/v1/status') return { thread_rounds: 1 };
      if (route === '/v1/thread-round') { w.starts.push(body); return w.answer ? w.answer(body) : finished(body); }
      throw Error('offline');
    };
    return hub;
  };
  t.after(async () => { for (const hub of w.hubs) await hub.close(); });
  await w.open();
  const thread = beforeRound2();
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
  // Hands a queued decision to the lead the way a delivery does.
  w.deliver = async match => {
    let record;
    await w.edit(saved => {
      const lead = saved.sessions[0], entry = lead.queue.find(match);
      entry.submit_id = `submit-${entry.id}`;
      record = require('../app/follow-through.js').reserve(saved, lead, entry);
      require('../app/follow-through.js').publish(saved, lead, entry, record, entry.text);
      if (record.state === 'pending') record.state = 'confirmed';
      lead.queue = saved.queues[lead.name] = lead.queue.filter(item => item !== entry);
      record = structuredClone(record);
    });
    return record;
  };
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
  assert.deepEqual(start.nextState(w.hub, await w.read()), { card: next.id, title: 'Search', work: 'plan', list: 'deferred', state: 'waiting', reason: null });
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
  await assert.rejects(w.command(decision), /replaced or removed/);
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
    if (given) await assert.rejects(w.command(decision), /replaced or removed/);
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
  assert.equal(start.nextState(w.hub, await w.read()).state, 'starting');

  const closed = await world(t, { pr: 'CLOSED' });
  await closed.edit(saved => { start.saveNext(saved, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await start.sweep(closed.hub);
  assert.equal((await closed.decisions()).length, 0);
  assert.equal(start.nextState(closed.hub, await closed.read()).state, 'waiting');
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
  const other = await world(t);
  await other.edit(thread => { start.saveNext(thread, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await assert.rejects(other.press('merged', 'next-round', 'Add search'), /already saved/);
});

test('Start this next plans exactly the saved items and uses the list', async t => {
  const w = await world(t);
  await w.press('deferred', 'start-saved');
  assert.equal(card(await w.read(), 'deferred').saved, 'starting');
  await assert.rejects(w.press('deferred', 'move-saved'), e => e.status === 409 && /already starting/.test(e.message));
  const decision = await w.deliver(entry => entry.follow?.round);
  assert.deepEqual(decision.round, { source: 'saved', card: 'deferred', title: 'Saved for later: Export to a file', work: 'plan', summary: 'Export to a file\nSort by date', list: 'deferred' });
  await assert.rejects(start.start(w.hub, w.id, LEAD, { record: decision.id, proof: decision.proof, title: decision.round.title, work: 'fix', list: 'deferred' }), /different round scope/);
  await w.command(decision);
  assert.equal(card(await w.read(), 'deferred').saved, 'started');
  assert.equal((await w.read()).round.work, 'plan');
});

test('a stopped decision gives the list back; a blocked or second round does not take it', async t => {
  const w = await world(t);
  await w.press('deferred', 'start-saved');
  const decision = await w.deliver(entry => entry.follow?.round);
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: decision.id, proof: decision.proof, outcome: 'stopped' });
  assert.equal(card(await w.read(), 'deferred').saved, 'open');
  await w.edit(thread => { start.saveNext(thread, { title: 'Next', work: 'fix', summary: 'Work' }); });
  await assert.rejects(w.press('deferred', 'start-saved'), e => e.status === 422 && /already saved/.test(e.message));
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
  await w.edit(thread => start.syncLists(thread));
  assert.equal(card(await w.read(), 'deferred').saved, 'starting', 'still queued for the lead');
  const answer = await w.deliver(entry => entry.follow?.card_id === question.id);
  await w.edit(thread => start.syncLists(thread));
  assert.equal(card(await w.read(), 'deferred').saved, 'starting', 'open with the lead');
  await w.hub.acceptCard({ thread_id: w.id, session: LEAD, kind: 'disposition', id: answer.id, proof: answer.proof, outcome: 'stopped' });
  assert.equal(card(await w.read(), 'deferred').saved, 'open');
  await w.press('deferred', 'leave-saved');
  await assert.rejects(w.ask({ list: 'deferred' }, 'again'), /saved list is not open/);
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
  await assert.rejects(w.press('deferred', 'move-saved'), /already moved/);
  const made = (await w.hub.allThreads()).filter(thread => thread.parent === w.id);
  assert.equal(made.length, 1);
  assert.deepEqual([made[0].title, made[0].parent_round, made[0].depends_on_parent, made[0].stub], ['Make First round solid', 1, true, true]);
  assert.match(made[0].context, /^Two-part follow-up for plan first\./);
  assert.match(made[0].context, /- Export to a file\n- Sort by date/); assert.match(made[0].context, /wc\/first\/abcdef123456/);
  assert.equal(card(await w.read(), 'deferred').moved_to, made[0].id);
  await w.hub.pollWaiting();
  assert.equal((await w.hub.thread(made[0].id)).ready, true);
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
  assert.deepEqual(Object.keys(chat.thread.next_round).sort(), ['card', 'reason', 'state', 'title', 'work']);
  assert.equal(chat.thread.round_start.allowed, true);
  const { listThreads } = require('../app/routes.js');
  assert.equal((await listThreads(w.hub)).find(row => row.id === w.id).next_round, undefined);
});
