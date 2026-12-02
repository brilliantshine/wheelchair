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
  for (let i = 0; i < 2; i++) await assert.rejects(hub.press(t.id, id, { action: 'run' }), /Couldn't start it on hub: no answer\. Try again\./);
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
    for (const [response, expected] of [[null, 'no answer'], [{ status: 500, body: { error: 'broken' } }, 'broken'], [{ status: 404, body: { error: 'missing' } }, 'missing'], [{ status: 200, body: {} }, 'no answer'], ['timeout', 'no answer']]) {
      answer = response === 'timeout' ? null : response;
      hub.client.commandStart = response === null ? async () => { throw new Error('offline'); } : client.commandStart.bind(client);
      await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && e.message === `Couldn't start it on hub: ${expected}. Try again.`);
      assert.equal((await chat(c, t, id)).state, 'waiting');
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
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && e.message === "Couldn't start it on hub: no answer. Try again.");
}));
test('machine HTTP error detail reaches press', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  hub.client.passThrough = async () => ({ status: 422, body: { error: 'cwd is not an existing directory' } });
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && e.message === "Couldn't start it on hub: cwd is not an existing directory. Try again.");
}));
test('transport failure stays untagged and press shows no answer', async () => fixture(async (c, t, id) => {
  const { Hub } = require('../app/hub.js'); const hub = new Hub({ stateDir: c.state });
  hub.client.passThrough = async () => { throw new Error('connection reset'); };
  await assert.rejects(hub.client.commandStart('hub', {}), e => e.message === 'connection reset' && !e.machineAnswer);
  await assert.rejects(hub.press(t.id, id, { action: 'run' }), e => e.status === 502 && e.message === "Couldn't start it on hub: no answer. Try again.");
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
  let saved = await hub.thread(t.id); let target = saved.cards.find(x => x.id === id); target.state = 'declined'; target.retracted_at = 'now'; saved.archived = true; await hub.save(saved);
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
