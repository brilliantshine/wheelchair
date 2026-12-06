'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const { validate, retractable } = require('../app/card.js');
const { applyCommandState, commandOutcome, terminalSafe } = require('../app/cards.js');
const { addNeeds } = require('../app/views.js');
const { cardBubble } = require('../../connectors/hub-common.js');
const { api, card, close, machinePost, setup, thread } = require('./helpers/app.js');
const base = { kind: 'command', command: 'printf hi', does: 'Prints hi', why: 'Check' };

async function fixture(work) {
  const context = await setup();
  try {
    const made = await thread(context);
    const posted = await card(context, made.id, made.sessions[0].name, base);
    assert.equal(posted.status, 202);
    await work(context, made, posted.body.id);
  } finally { await close(context); }
}
const press = (c, t, id, action) => api(c, `/threads/${t.id}/cards/${id}/press`, { method: 'POST', body: { action } });
const chat = async (c, t, id) => (await api(c, `/threads/${t.id}/chat`)).body.cards.find(x => x.id === id);
const outcome = (c, t, id, extra) => machinePost(c, '/machine/command-outcome', { id, thread_id: t.id, delivery_id: 'delivery', ...extra });

async function heard(c, t) {
  const name = t.sessions[0].name;
  const listed = (await api(c, '/threads')).body.threads.find(item => item.id === t.id);
  return [...(c.machine.sessions.get(name)?.submits || []), ...(listed.queues?.[name] || []).map(item => item.text)].filter(text => text.startsWith('[card '));
}

test('1 validation restricts fields, command and role', () => {
  assert.equal(validate('command', base, 'lead').ok, true);
  assert.equal(validate('command', base, 'worker').ok, false);
  for (const field of ['state', 'exit_code', 'output', 'truncated', 'reason']) assert.equal(validate('command', { ...base, [field]: 'x' }, 'lead').ok, false);
  for (const command of ['', '  ', 'a\0b', 'é'.repeat(2049)]) assert.equal(validate('command', { ...base, command }, 'lead').ok, false);
});
test('2 stored waiting; 3 retract waiting and reject running', async () => fixture(async (c, t, id) => {
  assert.equal((await chat(c, t, id)).state, 'waiting');
  const result = await card(c, t.id, t.sessions[0].name, { kind: 'retract', card: id, note: 'No longer needed' });
  assert.equal(result.status, 202); const saved = await chat(c, t, id);
  assert.equal(saved.state, 'declined'); assert.ok(saved.retracted_at);
  assert.deepEqual(await heard(c, t), []); assert.deepEqual(c.machine.calls.filter(call => call.path.startsWith('/v1/commands/')), []);
  const target = { id: 'x', kind: 'command', state: 'running' };
  assert.equal(retractable({ cards: [target] }, 'x').ok, true);
}));
test('4 talk and 5 decline queue lead messages', async () => fixture(async (c, t, id) => {
  const talk = await press(c, t, id, 'talk'); assert.equal(talk.status, 202); assert.equal(talk.body.text, 'talk about: command request');
  assert.equal((await chat(c, t, id)).state, 'waiting');
  assert.deepEqual(await heard(c, t), [`[card ${id}] talk about: command request`]);
  const declined = await press(c, t, id, 'decline'); assert.equal(declined.body.state, 'declined');
  assert.equal((await chat(c, t, id)).state, 'declined');
  assert.deepEqual(await heard(c, t), [`[card ${id}] talk about: command request`, `[card ${id}] declined`]);
}));
test('6 non-waiting and unknown press are refused', async () => fixture(async (c, t, id) => {
  assert.equal((await press(c, t, id, 'invalid')).status, 400);
  await press(c, t, id, 'decline'); assert.equal((await press(c, t, id, 'run')).status, 409);
}));
test('10 outcome validates, applies waiting and ignores repeated terminal results', async () => fixture(async (c, t, id) => {
  assert.equal((await outcome(c, t, id, { state: 'ran' })).status, 400);
  assert.equal((await outcome(c, { id: 'unknown' }, id, { state: 'running' })).status, 409);
  assert.equal((await outcome(c, t, 'bad', { state: 'running' })).status, 409);
  const other = await card(c, t.id, t.sessions[0].name, { kind: 'question', fits: 'Fits', question: 'Why?', options: [{ id: 'a', label: 'A', consequence: 'A' }, { id: 'b', label: 'B', consequence: 'B' }], leaning: 'a', why: 'Why' });
  assert.equal(other.status, 202);
  assert.equal((await outcome(c, t, other.body.id, { state: 'running' })).status, 409);
  assert.equal((await outcome(c, t, id, { state: 'ran', exit_code: 0, output: 'done' })).body.state, 'ran');
  assert.equal((await outcome(c, t, id, { state: 'ran', exit_code: 1, output: 'other' })).body.state, 'ran');
  assert.equal((await chat(c, t, id)).output, 'done');
  assert.equal((await chat(c, t, id)).exit_code, 0);
  assert.deepEqual(await heard(c, t), [`[card ${id}] ran: exit 0\ndone`]);
}));
test('11 terminal escapes reach both card and lead', async () => fixture(async (c, t, id) => {
  const raw = '\x1b[31mred\x1b[0m\x1b]0;title\x07\x1b\r\x07\x85';
  const safe = 'red\\x1b\\r\\x07\\u0085';
  assert.equal((await outcome(c, t, id, { state: 'ran', exit_code: 0, output: raw })).status, 200);
  assert.equal((await chat(c, t, id)).output, safe);
  assert.deepEqual(await heard(c, t), [`[card ${id}] ran: exit 0\n${safe}`]);
}));
test('12 failure output reaches lead', async () => {
  const c = { id: 'x', kind: 'command', state: 'waiting', session: 'lead' };
  const t = { cards: [c], sessions: [{ name: 'lead', role: 'lead', live: true }] };
  const messages = []; const hub = { save: async () => {}, enqueue: async (_t, _n, text) => messages.push(text) };
  await applyCommandState(hub, t, 'x', { state: 'running' });
  await applyCommandState(hub, t, 'x', { state: 'failed', reason: 'timed out after 10 minutes', output: 'partial' });
  await applyCommandState(hub, t, 'x', { state: 'failed', reason: 'again' });
  assert.deepEqual(messages, ['[card x] run failed: timed out after 10 minutes\npartial']);
});
test('14 running then ran and repeated ran sends one message', async () => fixture(async (c, t, id) => {
  assert.equal((await outcome(c, t, id, { state: 'running' })).body.state, 'running');
  assert.deepEqual(await heard(c, t), []);
  assert.equal((await outcome(c, t, id, { state: 'ran', exit_code: 0, output: 'done' })).body.state, 'ran');
  assert.equal((await outcome(c, t, id, { state: 'ran', exit_code: 0, output: 'done' })).body.state, 'ran');
  assert.deepEqual(await heard(c, t), [`[card ${id}] ran: exit 0\ndone`]);
}));
test('13 bubble hides command output', () => assert.equal(cardBubble('[card abc] ran: exit 0\nlots of output'), 'ran: exit 0'));
test('15 archived outcome stores without a message', async () => {
  const t = { archived: true, cards: [{ id: 'x', kind: 'command', state: 'waiting' }], sessions: [{ name: 'lead', role: 'lead', live: true }] };
  let saved = false; const hub = { save: async () => { saved = true; }, enqueue: async () => assert.fail('queued') };
  await applyCommandState(hub, t, 'x', { state: 'ran', exit_code: 0 }); assert.equal(t.cards[0].state, 'ran'); assert.equal(saved, true);
});
test('16 needs you follows waiting and withdrawal', () => {
  const card = { id: 'x', kind: 'command', state: 'waiting' }; const t = { id: 't', cards: [card] }; let needs = [];
  addNeeds(needs, t); assert.equal(needs[0].title, 'Run a command?');
  for (const state of ['running', 'declined']) { card.state = state; needs = []; addNeeds(needs, t); assert.equal(needs.length, 0); }
  card.state = 'waiting'; card.retracted_at = 'now'; needs = []; addNeeds(needs, t); assert.equal(needs.length, 0);
});

test('7 run sends command and worktree; 8 failure leaves waiting; 9 retry repeats body', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  const calls = []; hub.client.commandStart = async (machine, body) => { calls.push({ machine, body }); throw new Error('offline'); };
  for (let i = 0; i < 2; i++) await assert.rejects(hub.press(t.id, id, { action: 'run' }), /Couldn't confirm it started on hub: no answer\. Try again\./);
  assert.deepEqual(calls[0], calls[1]); assert.equal((await chat(c, t, id)).state, 'starting');
  const saved = await hub.thread(t.id);
  assert.deepEqual(calls[0], { machine: 'hub', body: { id, thread_id: t.id, command: base.command, cwd: saved.worktree } });
  hub.client.commandStart = async () => ({ state: 'running' });
  assert.equal((await hub.press(t.id, id, { action: 'run' })).state, 'running');
}));
test('17 handoff blocks waiting and running and records history', () => {
  const { quietReason, historyText } = require('../app/handoff.js');
  const card = { kind: 'command', command: 'echo hi', state: 'waiting', exit_code: 2, reason: 'oops' };
  const thread = { cards: [card], sessions: [] };
  assert.equal(quietReason({}, thread), 'A command is waiting');
  card.state = 'running'; assert.equal(quietReason({}, thread), 'A command is waiting');
  card.state = 'ran'; assert.equal(quietReason({}, thread), null);
  assert.equal(historyText(card), 'echo hi\nran\nexit 2\noops');
});

test('3 running retract is refused; 4 talk needs a live lead; 6 archived and assistant refusals', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  let saved = await hub.thread(t.id); saved.sessions.forEach(s => { s.live = false; }); await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'talk' }), /no live lead/);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }, 'assistant'), e => e.status === 403 && e.message === 'a command to run needs you');
  const { runPolicy } = require('../app/project-lead-actions.js');
  await assert.rejects(runPolicy(hub, { action: 'press', thread: t.id, card: id }, { target: async () => {} }), e => e.status === 403 && e.message === 'that needs you');
  saved = await hub.thread(t.id); saved.archived = true; await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }, 'assistant'), /thread is archived/);
  saved.archived = false; saved.cards.find(x => x.id === id).state = 'running'; await hub.save(saved);
  const result = await card(c, t.id, t.sessions[0].name, { kind: 'retract', card: id, note: 'Done' });
  assert.equal(result.status, 422); assert.equal(result.body.detail, 'the command is already running');
}));
test('8 press failures from throw, 500, 404, invalid answer and timeout leave waiting', async () => fixture(async (c, t, id) => {
  const http = require('node:http'); const { MachineClient } = require('../app/machine-client.js');
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  let answer = { status: 500, body: { error: 'broken' } };
  const server = http.createServer((_req, res) => { if (!answer) return; res.writeHead(answer.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer.body)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const client = new MachineClient({ machine: async () => ({ address: '127.0.0.1', port: server.address().port }) }); client.commandStartTimeout = 1000;
  try {
    for (const [response, expected] of [[null, 'no answer'], [{ status: 500, body: { error: 'broken' } }, 'broken'], [{ status: 200, body: {} }, 'no answer'], ['timeout', 'no answer']]) {
      answer = response === 'timeout' ? null : response;
      hub.client.commandStart = response === null ? async () => { throw new Error('offline'); } : client.commandStart.bind(client);
      await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && e.message === `Couldn't confirm it started on hub: ${expected}. Try again.`);
      assert.equal((await chat(c, t, id)).state, 'starting');
    }
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}));


test('withdrawn command press checks archive first', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  let saved = await hub.thread(t.id); saved.cards.find(x => x.id === id).retracted_at = 'now'; await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 422 && e.message === 'this card was withdrawn');
  saved = await hub.thread(t.id); saved.archived = true; await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 409 && e.message === 'thread is archived');
}));
test('untagged connection refusal shows no answer', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  hub.client.commandStart = async () => { throw new Error('connect ECONNREFUSED 127.0.0.1:1'); };
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && e.message === "Couldn't confirm it started on hub: no answer. Try again.");
}));
test('machine HTTP error detail reaches press', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  hub.client.passThrough = async () => ({ status: 422, body: { error: 'cwd is not an existing directory' } });
  assert.equal((await hub.press(t.id, id, { action: 'run' })).state, 'failed');
}));
test('transport failure stays untagged and press shows no answer', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  hub.client.passThrough = async () => { throw new Error('connection reset'); };
  await assert.rejects(hub.client.commandStart('hub', {}), e => e.message === 'connection reset' && !e.machineAnswer);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && e.message === "Couldn't confirm it started on hub: no answer. Try again.");
}));

const { Hub } = require('../app/hub.js');
async function setStarting(hub, t, id, at = 1000) {
  const saved = await hub.thread(t.id); const command = saved.cards.find(c => c.id === id);
  command.state = 'starting'; command.starting_at = at; await hub.save(saved);
}
test('safety 1 and 2 persist each dispatch before calling machine and refuse retraction', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state }); let time = 1000; hub.now = () => time;
  hub.client.commandStart = async () => {
    const saved = await hub.thread(t.id); const command = saved.cards.find(x => x.id === id);
    assert.equal(command.state, 'starting'); assert.equal(command.starting_at, time); throw new Error('lost');
  };
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), /Couldn't confirm/);
  const retracted = await card(c, t.id, t.sessions[0].name, { kind: 'retract', card: id, note: 'stop' });
  assert.equal(retracted.status, 422); assert.equal(retracted.body.detail, 'the command is already starting');
  time = 2000; await assert.rejects(hub.press(t.id, id, { action: 'run' }), /Couldn't confirm/);
}));
test('safety 3 and 4 first and retry HTTP refusal matrix', async () => {
  for (const retry of [false, true]) for (const code of [400, 401, 403, 404, 409, 422]) await fixture(async (c, t, id) => {
    const hub = new Hub({ stateDir: c.state }); if (retry) await setStarting(hub, t, id);
    hub.client.passThrough = async () => ({ status: code, body: { error: `refused ${code}` } });
    const definitive = !retry || [400, 409, 422].includes(code);
    if (definitive) {
      assert.equal((await hub.press(t.id, id, { action: 'run' })).state, 'failed');
      assert.equal((await chat(c, t, id)).reason, `refused ${code}`);
      assert.deepEqual(await heard(c, t), [`[card ${id}] run failed: refused ${code}`]);
    } else {
      await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502);
      assert.equal((await chat(c, t, id)).state, 'starting');
    }
  });
});
test('safety 5 talk from starting leaves state unchanged', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state }); await setStarting(hub, t, id);
  await hub.press(t.id, id, { action: 'talk' }); assert.equal((await chat(c, t, id)).state, 'starting');
  assert.deepEqual(await heard(c, t), [`[card ${id}] talk about: command request`]);
}));
test('safety 6 and 7 decline adopts machine response', async () => {
  for (const state of ['declined', 'running', 'ran', 'failed']) await fixture(async (c, t, id) => {
    const hub = new Hub({ stateDir: c.state }); await setStarting(hub, t, id);
    hub.client.commandDecline = async (_machine, body) => { assert.deepEqual(body, { id, thread_id: t.id }); return { state, ...(state === 'ran' ? { exit_code: 0 } : {}) }; };
    assert.equal((await hub.press(t.id, id, { action: 'decline' })).state, state);
    assert.equal((await heard(c, t)).length, state === 'running' ? 0 : 1);
  });
});
test('safety 8 and 9 decline waits for cutoff then ignores late outcome', async () => {
  for (const offline of [true, false]) await fixture(async (c, t, id) => {
    const hub = new Hub({ stateDir: c.state }); hub.commandStartingCutoffMs = 120000; let time = 1000; hub.now = () => time;
    await setStarting(hub, t, id, time);
    hub.client.commandDecline = async () => { const e = new Error(offline ? 'offline' : 'missing'); if (!offline) { e.machineAnswer = true; e.status = 404; } throw e; };
    await assert.rejects(hub.press(t.id, id, { action: 'decline' }), e => e.status === 502 && /about 2 min/.test(e.message));
    assert.equal((await chat(c, t, id)).state, 'starting'); time += 120000;
    assert.equal((await hub.press(t.id, id, { action: 'decline' })).state, 'declined');
    const late = await outcome(c, t, id, { state: 'ran', exit_code: 0 }); assert.equal(late.body.changed, false);
    assert.deepEqual(await heard(c, t), [`[card ${id}] declined`]);
  });
});
test('safety 10 callback accepts real outcomes from starting and rejects declined', async () => {
  for (const state of ['running', 'ran', 'failed']) await fixture(async (c, t, id) => {
    const hub = new Hub({ stateDir: c.state }); await setStarting(hub, t, id);
    assert.equal((await outcome(c, t, id, { state: 'declined' })).status, 400);
    const result = await outcome(c, t, id, { state, ...(state === 'ran' ? { exit_code: 0 } : {}) });
    assert.equal(result.body.state, state); assert.equal(result.body.changed, true);
  });
});
test('safety 11 and 12 archive guards current dispatch and settles stale starting', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state }); let time = 1000; hub.now = () => time; hub.commandStartingCutoffMs = 100;
  let saved = await hub.thread(t.id); saved.package = { items: [] }; saved.asides = [{ id: 'a', status: 'open', turn: { id: 'turn-1' } }];
  saved.cards.find(x => x.id === id).state = 'running'; await hub.save(saved);
  await assert.rejects(hub.archive(t.id), /still running/);
  saved = await hub.thread(t.id); assert.equal(saved.asides[0].status, 'open'); assert.equal(saved.asides[0].turn.id, 'turn-1'); assert.equal(saved.package.stopped_at, undefined);
  await setStarting(hub, t, id, time); time += 90;
  hub.client.commandStart = async () => { throw new Error('lost'); }; await assert.rejects(hub.press(t.id, id, { action: 'run' }), /Couldn't confirm/);
  time += 20; await assert.rejects(hub.archive(t.id), /may still be starting/);
  saved = await hub.thread(t.id); assert.equal(saved.asides[0].status, 'open'); assert.equal(saved.asides[0].turn.id, 'turn-1'); assert.equal(saved.package.stopped_at, undefined);
  time += 80; const archiveCalls = [];
  hub.prepareCall = async (_, route, method, body) => async () => { archiveCalls.push({ route, method, body }); const e = new Error('machine running'); e.status = 409; throw e; };
  await assert.rejects(hub.archive(t.id), /machine running/);
  assert.deepEqual(archiveCalls[0].body.aside_turn_ids, ['turn-1']);
  saved = await hub.thread(t.id); assert.equal(saved.asides[0].status, 'open'); assert.equal(saved.asides[0].turn.id, 'turn-1'); assert.equal(saved.package.stopped_at, undefined);
  const calls = [];
  hub.prepareCall = async (_, route, method, body) => async () => { calls.push({ route, method, body }); return { kept: [], uploads_removed: true, aside_turns_stopped: ['turn-1'] }; };
  await hub.archive(t.id);
  assert.deepEqual(calls.map(x => `${x.method} ${x.route}`), ['POST /v1/archive']);
  assert.deepEqual(calls[0].body.aside_turn_ids, ['turn-1']);
  saved = await hub.thread(t.id); assert.equal(saved.archived, true); assert.equal(saved.asides[0].status, 'closed'); assert.equal(saved.asides[0].turn, null); assert.deepEqual(saved.pending_cancels || [], []); assert.equal(saved.cards.find(x => x.id === id).state, 'declined'); assert.deepEqual(await heard(c, t), []);
}));
test('safety 14 needs chat freshness and handoff see starting', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state }); const at = Date.now(); await setStarting(hub, t, id, at);
  const saved = await hub.thread(t.id); let needs = []; addNeeds(needs, saved); assert.equal(needs[0].title, 'Run a command?');
  assert.equal(require('../app/handoff.js').quietReason({}, { cards: saved.cards, sessions: [] }), 'A command is waiting');
  assert.equal((await chat(c, t, id)).starting_fresh, true);
  await setStarting(hub, t, id, Date.now() - 10001); assert.equal((await chat(c, t, id)).starting_fresh, false);
}));
test('safety 2 real client treats non-JSON error as uncertain', async () => fixture(async (c, t, id) => {
  const http = require('node:http'); const { MachineClient } = require('../app/machine-client.js');
  const server = http.createServer((_req, res) => { res.writeHead(500); res.end('not json'); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const hub = new Hub({ stateDir: c.state }); const client = new MachineClient({ machine: async () => ({ port: server.address().port }) });
    hub.client.commandStart = client.commandStart.bind(client);
    await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && /no answer/.test(e.message));
    assert.equal((await chat(c, t, id)).state, 'starting');
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}));
test('safety 13 project removal reports blocked command archive', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state }); let saved = await hub.thread(t.id);
  saved.cards.find(x => x.id === id).state = 'running'; await hub.save(saved);
  const result = await require('../app/routes.js').removeProject(hub, { path: saved.project });
  assert.equal(result.status, 409); assert.match(result.body.failed[0].reason, /command is still running/);
  assert.equal((await hub.thread(t.id)).archived, false);
}));

test('live running updates save only changes and ignore late updates', async () => {
  const c = { id: 'x', kind: 'command', state: 'waiting' }, t = { cards: [c], sessions: [] };
  let saves = 0; const hub = { save: async () => saves++, enqueue: async () => assert.fail('unexpected message') };
  assert.equal(await applyCommandState(hub, t, 'x', { state: 'running', output: '\x1b[31mred', truncated: false }), true);
  assert.equal(c.output, 'red'); assert.equal(c.truncated, false);
  assert.equal(await applyCommandState(hub, t, 'x', { state: 'running', output: 'red', truncated: false }), false);
  assert.equal(saves, 1);
  assert.equal(await applyCommandState(hub, t, 'x', { state: 'running', output: 'more', truncated: true }), true);
  await applyCommandState(hub, t, 'x', { state: 'ran', exit_code: 0 });
  assert.equal(await applyCommandState(hub, t, 'x', { state: 'running', output: 'late' }), false); assert.equal(c.output, 'more');
});
test('command bubbles retain only the result line', () => {
  for (const line of ['ran: exit 0', 'sudo ran: exit 1', 'run failed: timeout']) assert.equal(cardBubble(`[card x] ${line}\noutput`), line);
  for (const line of ['declined', 'expired']) assert.equal(cardBubble(`[card x] ${line}`), line);
});
test('expiry delivers once and clears Needs you', async () => {
  const c = { id: 'x', kind: 'command', state: 'waiting' }, t = { id: 't', cards: [c], sessions: [{ role: 'lead', name: 'lead', live: true }] };
  const messages = []; const hub = { enqueue: async (_t, _l, text) => messages.push(text), save: async () => {} };
  assert.equal(await applyCommandState(hub, t, 'x', { state: 'expired', output: 'ignored', reason: 'ignored' }), true);
  assert.equal(c.output, undefined); assert.equal(c.reason, undefined); const needs = []; addNeeds(needs, t); assert.deepEqual(needs, []);
  assert.equal(await applyCommandState(hub, t, 'x', { state: 'expired' }), false); assert.deepEqual(messages, ['[card x] expired']);
});
test('sweep respects age, state, frozen, archive, and changing settings inside lock', async () => {
  const { Hub } = require('../app/hub.js'); const settings = require('../app/settings.js');
  const now = Date.now(), old = new Date(now - 90 * 60_000).toISOString();
  const make = (id, state = 'waiting') => ({ id, kind: 'command', state, created_at: old });
  for (const later of [0, 240]) {
    const t = { id: 't', cards: [make('a'), make('b'), make('running', 'running')], sessions: [] };
    const archived = { id: 'archived', archived: true, cards: [make('c')], sessions: [] };
    const frozen = { id: 'frozen', handed_off: true, cards: [make('d')], sessions: [] };
    let value = 60, locks = 0; const original = settings.load;
    settings.load = async () => ({ command_expiry_minutes: value });
    const hub = { runningHandoffOps: new Set(), allThreads: async () => [t, archived, frozen], withThread: async (_id, fn) => { locks++; await fn(); }, thread: async () => t, save: async () => { value = later; } };
    try { await Hub.prototype.expireCommands.call(hub, now); assert.equal(locks, 1); assert.deepEqual(t.cards.map(c => c.state), ['expired', 'waiting', 'running']); assert.equal(archived.cards[0].state, 'waiting'); assert.equal(frozen.cards[0].state, 'waiting'); value = 0; await Hub.prototype.expireCommands.call(hub, now); assert.equal(locks, 1); }
    finally { settings.load = original; }
  }
});
test('press expires all actions and withdrawn ordering is preserved', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  for (const action of ['run', 'decline', 'talk']) {
    let saved = await hub.thread(t.id); const target = saved.cards.find(x => x.id === id); target.created_at = new Date(Date.now() - 61 * 60_000).toISOString(); target.state = 'waiting'; await hub.save(saved);
    await assert.rejects(hub.press(t.id, id, { action }), e => e.status === 409 && e.message === 'this command is no longer waiting');
    assert.equal((await hub.thread(t.id)).cards.find(x => x.id === id).state, 'expired');
  }
  let saved = await hub.thread(t.id); let target = saved.cards.find(x => x.id === id);
  target.state = 'waiting'; target.created_at = new Date().toISOString(); await hub.save(saved);
  assert.equal((await card(c, t.id, t.sessions[0].name, { kind: 'retract', card: id, note: 'No longer needed' })).status, 202);
  saved = await hub.thread(t.id); target = saved.cards.find(x => x.id === id);
  assert.equal(target.state, 'declined'); assert.ok(target.retracted_at);
  saved.archived = true; await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }, 'assistant'), e => e.status === 409 && e.message === 'thread is archived');
  saved.archived = false; await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }, 'assistant'), e => e.status === 403 && e.message === 'a command to run needs you');
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 409 && e.message === 'this command is no longer waiting');
  target.state = 'waiting'; await hub.save(saved); hub.client.commandStart = async () => assert.fail('started withdrawn card');
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 422 && e.message === 'this card was withdrawn');
  saved.cards.push({ id: 'other', kind: 'question', retracted_at: 'now' }); await hub.save(saved);
  await assert.rejects(hub.press(t.id, 'other', { action: 'run' }), e => e.status === 422 && e.message === 'this card was withdrawn');
  assert.equal((await heard(c, t)).filter(x => x === `[card ${id}] expired`).length, 3);
}));
test('startup and wait timer invoke expiry', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  const saved = await hub.thread(t.id); saved.cards.find(x => x.id === id).created_at = new Date(Date.now() - 61 * 60_000).toISOString(); await hub.save(saved);
  try {
    await hub.init(); assert.equal((await hub.thread(t.id)).cards.find(x => x.id === id).state, 'expired');
    let calls = 0; hub.expireCommands = async () => { calls++; }; hub.waitTimer._onTimeout(); await hub.waitPromise; assert.equal(calls, 1);
  } finally { await hub.close(); }
}));

async function setCommandState(hub, t, id, state, extra = {}) {
  const saved = await hub.thread(t.id);
  Object.assign(saved.cards.find(x => x.id === id), { state }, extra);
  await hub.save(saved);
}

test('stop 1 and 2 real client relays stop and running ticks retain cancelling', async () => fixture(async (c, t, id) => {
  const http = require('node:http'); const { MachineClient } = require('../app/machine-client.js');
  const requests = [];
  const server = http.createServer((req, res) => {
    const chunks = []; req.on('data', chunk => chunks.push(chunk)); req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8'); const body = raw ? JSON.parse(raw) : null;
      requests.push({ path: req.url, method: req.method, body });
      res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ state: 'running', cancelling: true }));
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const hub = new Hub({ stateDir: c.state }); const client = new MachineClient({ machine: async () => ({ port: server.address().port }) });
    hub.client.commandCancel = client.commandCancel.bind(client); await setCommandState(hub, t, id, 'running');
    assert.deepEqual(await hub.press(t.id, id, { action: 'stop' }), { queued: false, state: 'running', cancelling: true });
    assert.deepEqual(requests, [{ path: '/v1/commands/cancel', method: 'POST', body: { id, thread_id: t.id } }]);
    await assert.rejects(hub.archive(t.id), /still running/);
    for (const extra of [{}, { cancelling: false }]) {
      assert.equal((await outcome(c, t, id, { state: 'running', ...extra })).status, 200);
      assert.equal((await chat(c, t, id)).cancelling, true);
    }
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
}));

test('stop 3 machine conflict and failures leave stop retryable', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state }); await setCommandState(hub, t, id, 'running');
  for (const [response, code, detail] of [
    [{ status: 409, body: { error: 'this command is already finishing' } }, 409, 'this command is already finishing'],
    [{ status: 500, body: { error: 'broken' } }, 502, "Couldn't reach hub to stop the command: broken. Try again."],
    [{ status: 200, body: {} }, 502, "Couldn't reach hub to stop the command: no answer. Try again."],
    [null, 502, "Couldn't reach hub to stop the command: no answer. Try again."],
  ]) {
    hub.client.passThrough = async () => { if (!response) throw new Error('offline'); return response; };
    await assert.rejects(hub.press(t.id, id, { action: 'stop' }), e => e.status === code && e.message === detail);
    const saved = (await hub.thread(t.id)).cards.find(x => x.id === id);
    assert.equal(saved.state, 'running'); assert.equal(saved.cancelling, undefined);
  }
  hub.client.passThrough = async () => ({ status: 200, body: { state: 'running', cancelling: true } });
  assert.equal((await hub.press(t.id, id, { action: 'stop' })).cancelling, true);
}));

test('stop 4 rejects non-running, assistant and archived presses', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state });
  for (const state of ['waiting', 'starting', 'ran', 'cancelled']) {
    await setCommandState(hub, t, id, state);
    await assert.rejects(hub.press(t.id, id, { action: 'stop' }), e => e.status === 409 && e.message === 'this command is not running');
  }
  await setCommandState(hub, t, id, 'running');
  await assert.rejects(hub.press(t.id, id, { action: 'stop' }, 'assistant'), e => e.status === 403);
  const saved = await hub.thread(t.id); saved.archived = true; await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'stop' }), e => e.status === 409 && e.message === 'thread is archived');
}));

test('stop 5 cancelled sanitizes output, notifies once and allows archive', async () => {
  for (const output of ['\x1b[31mpartial\x1b[0m\x07', '']) await fixture(async (c, t, id) => {
    const hub = new Hub({ stateDir: c.state }); await setCommandState(hub, t, id, 'running', { cancelling: true });
    assert.equal((await outcome(c, t, id, { state: 'cancelled', output, truncated: true })).body.changed, true);
    const saved = (await hub.thread(t.id)).cards.find(x => x.id === id); const safe = terminalSafe(output);
    assert.equal(saved.state, 'cancelled'); assert.equal(saved.cancelling, undefined); assert.equal(saved.output, safe); assert.equal(saved.truncated, true);
    assert.deepEqual(await heard(c, t), [`[card ${id}] cancelled${safe ? `\n${safe}` : ''}`]);
    for (const status of [{ state: 'cancelled', output: 'again' }, { state: 'ran', exit_code: 0 }, { state: 'failed' }]) {
      assert.equal((await outcome(c, t, id, status)).body.changed, false);
    }
    assert.equal((await heard(c, t)).length, 1);
    hub.call = async () => ({ kept: [], uploads_removed: true, aside_turns_stopped: [] });
    await hub.archive(t.id); assert.equal((await hub.thread(t.id)).archived, true);
  });
});

test('stop 6 recovery preserves live output and truncation', async () => fixture(async (c, t, id) => {
  const hub = new Hub({ stateDir: c.state }); await setCommandState(hub, t, id, 'running', { cancelling: true, output: 'live', truncated: true });
  assert.equal((await outcome(c, t, id, { state: 'cancelled' })).body.changed, true);
  const saved = (await hub.thread(t.id)).cards.find(x => x.id === id);
  assert.equal(saved.output, 'live'); assert.equal(saved.truncated, true); assert.equal(saved.cancelling, undefined);
  assert.deepEqual(await heard(c, t), [`[card ${id}] cancelled\nlive`]);
}));

test('stop 7 cancelled bubbles hide partial output', () => {
  assert.equal(cardBubble('[card x] cancelled\npartial\nmore'), 'cancelled');
  assert.equal(cardBubble('[card x] cancelled'), 'cancelled');
  assert.equal(cardBubble('[card x] cancelled elsewhere\nmore'), 'cancelled elsewhere\nmore');
});

test('stop 8 terminal cancel replies reconcile immediately', async () => {
  for (const state of ['ran', 'failed', 'cancelled']) await fixture(async (c, t, id) => {
    const hub = new Hub({ stateDir: c.state }); await setCommandState(hub, t, id, 'running', { cancelling: true });
    hub.client.commandCancel = async () => ({ state, output: 'partial', ...(state === 'ran' ? { exit_code: 0 } : {}), ...(state === 'failed' ? { reason: 'bad' } : {}) });
    assert.deepEqual(await hub.press(t.id, id, { action: 'stop' }), { queued: false, state });
    const saved = (await hub.thread(t.id)).cards.find(x => x.id === id); assert.equal(saved.cancelling, undefined);
    const line = { ran: 'ran: exit 0\npartial', failed: 'run failed: bad\npartial', cancelled: 'cancelled\npartial' }[state];
    assert.deepEqual(await heard(c, t), [`[card ${id}] ${line}`]);
  });
});
