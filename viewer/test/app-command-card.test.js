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
  const target = { id: 'x', kind: 'command', state: 'running' };
  assert.equal(retractable({ cards: [target] }, 'x').ok, true);
}));
test('4 talk and 5 decline queue lead messages', async () => fixture(async (c, t, id) => {
  const talk = await press(c, t, id, 'talk'); assert.equal(talk.status, 202); assert.equal(talk.body.text, 'talk about: command request');
  assert.equal((await chat(c, t, id)).state, 'waiting');
  const declined = await press(c, t, id, 'decline'); assert.equal(declined.body.state, 'declined');
  assert.equal((await chat(c, t, id)).state, 'declined');
}));
test('6 non-waiting and unknown press are refused', async () => fixture(async (c, t, id) => {
  assert.equal((await press(c, t, id, 'invalid')).status, 400);
  await press(c, t, id, 'decline'); assert.equal((await press(c, t, id, 'run')).status, 409);
}));
test('10 outcome validates, applies waiting and ignores repeated terminal results', async () => fixture(async (c, t, id) => {
  assert.equal((await outcome(c, t, id, { state: 'ran' })).status, 400);
  assert.equal((await outcome(c, { id: 'unknown' }, id, { state: 'running' })).status, 409);
  assert.equal((await outcome(c, t, 'bad', { state: 'running' })).status, 409);
  assert.equal((await outcome(c, t, id, { state: 'ran', exit_code: 0, output: 'done' })).body.state, 'ran');
  assert.equal((await outcome(c, t, id, { state: 'ran', exit_code: 1, output: 'other' })).body.state, 'ran');
  assert.equal((await chat(c, t, id)).output, 'done');
}));
test('11 terminal escapes remove CSI and OSC and expose controls', () => {
  assert.equal(terminalSafe('\x1b[31mred\x1b[0m\x1b]0;title\x07\x1b\r\x07\x85'), 'red\\x1b\\r\\x07\\u0085');
});
test('12 failure output and 14 one message across transitions', async () => {
  const c = { id: 'x', kind: 'command', state: 'waiting', session: 'lead' };
  const t = { cards: [c], sessions: [{ name: 'lead', role: 'lead', live: true }] };
  const messages = []; const hub = { save: async () => {}, enqueue: async (_t, _n, text) => messages.push(text) };
  await applyCommandState(hub, t, 'x', { state: 'running' });
  await applyCommandState(hub, t, 'x', { state: 'failed', reason: 'timed out after 10 minutes', output: 'partial' });
  await applyCommandState(hub, t, 'x', { state: 'failed', reason: 'again' });
  assert.deepEqual(messages, ['[card x] run failed: timed out after 10 minutes\npartial']);
});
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
  for (let i = 0; i < 2; i++) await assert.rejects(hub.press(t.id, id, { action: 'run' }), /Couldn't start it on hub: offline\. Try again\./);
  assert.deepEqual(calls[0], calls[1]); assert.equal((await chat(c, t, id)).state, 'waiting');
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
  await assert.rejects(hub.press(t.id, id, { action: 'run' }, 'assistant'), /a command to run needs you/);
  saved = await hub.thread(t.id); saved.archived = true; await hub.save(saved);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }, 'assistant'), /thread is archived/);
  saved.archived = false; saved.cards.find(x => x.id === id).state = 'running'; await hub.save(saved);
  const result = await card(c, t.id, t.sessions[0].name, { kind: 'retract', card: id, note: 'Done' });
  assert.equal(result.status, 422); assert.equal(result.body.message, 'the command is already running');
}));
test('8 machine start handles 500, 404, invalid answer and timeout', async () => {
  const http = require('node:http'); const { MachineClient } = require('../app/machine-client.js');
  let answer = { status: 500, body: { error: 'broken' } };
  const server = http.createServer((_req, res) => { if (!answer) return; res.writeHead(answer.status, { 'content-type': 'application/json' }); res.end(JSON.stringify(answer.body)); });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const client = new MachineClient({ machine: async () => ({ address: '127.0.0.1', port: server.address().port }) }); client.commandStartTimeout = 40;
  try {
    await assert.rejects(client.commandStart('hub', {}), /broken/);
    answer = { status: 404, body: { error: 'missing' } }; await assert.rejects(client.commandStart('hub', {}), /missing/);
    answer = { status: 201, body: { state: 'running' } }; await assert.rejects(client.commandStart('hub', {}), /no answer/);
    answer = null; await assert.rejects(client.commandStart('hub', {}), /machine timeout/);
  } finally { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
});
