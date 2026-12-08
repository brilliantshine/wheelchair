'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const adapter = require('../../connectors/codex/hub');
const { sessionChatItemsWithProof, transcriptItems } = require('../app/chat');
const line = value => JSON.stringify(value) + '\n';
const event = (type, extra = {}) => line({ type: 'event_msg', payload: { type, ...extra } });
const context = id => line({ type: 'turn_context', payload: { turn_id: id } });
const message = (role, text) => line({ type: 'response_item', payload: { type: 'message', role, content: [{ type: role === 'user' ? 'input_text' : 'output_text', text }] } });
const receipt = (id, text) => event('item_completed', { turn_id: id, item: { type: 'UserMessage', content: [{ type: 'input_text', text }] } });
const call = line({ type: 'response_item', payload: { type: 'function_call', name: 'shell', call_id: 'c', arguments: 'x' } });
const result = line({ type: 'response_item', payload: { type: 'function_call_output', call_id: 'c', output: 'done' } });

test('Codex incremental coordinates retain provisional receipts and match fresh parsing', () => {
  const thread = { id: 't' }, state = adapter.createChatState();
  const chunks = [event('task_started', { turn_id: 'a' }) + event('user_message', { message: 'same' }) + context('a') + message('user', 'same') + call,
    receipt('a', 'same'), event('user_message', { message: 'same' }),
    event('task_complete', { turn_id: 'a' }) + event('task_started', { turn_id: 'b' }) + context('b') + message('user', 'same') + message('assistant', 'answer'),
    receipt('b', 'same') + event('turn_aborted', { turn_id: 'b' }) + result,
    event('task_started', { turn_id: 'c' }) + context('c') + message('user', 'same') + event('task_complete', { turn_id: 'c' })];
  let raw = '', offset = 0, items;
  for (const chunk of chunks) {
    raw += chunk;
    items = adapter.appendChat(state, chunk, offset, thread, 'lead');
    offset += Buffer.byteLength(chunk);
    assert.deepEqual(items, adapter.parseChat(raw, thread, 'lead'));
  }
  const humans = items.filter(item => item.type === 'human');
  assert.equal(humans.length, 3);
  assert.equal(humans[0]._transcript_record.offsets.length, 2); // duplicate user receipts are ambiguous
  assert.equal(humans[1]._transcript_record.offsets.length, 2);
  assert.match(items.find(item => item.type === 'tool').detail, /done/);
  assert.equal(state.activeHumanTurn, null);
});

test('Codex tail transfers and parses only new bytes at scale', async () => {
  const thread = { id: 't', machine: 'm' }, session = { name: 'codex-tail', cli: 'codex' };
  const turn = event('task_started', { turn_id: 'x' }) + context('x') + message('user', 'same') + message('assistant', 'x'.repeat(990)) + event('task_complete', { turn_id: 'x' });
  let raw = turn.repeat(14500), transferred = 0, parsed = 0;
  const hub = { call: async (_machine, route) => {
    const q = new URL(route, 'http://test').searchParams;
    const end = Buffer.byteLength(raw), start = q.get('tail') === '1' ? Number(q.get('offset')) : 0;
    const data = Buffer.from(raw).subarray(start).toString(); transferred += Buffer.byteLength(data);
    return { gen: 'g', start, end, data };
  } };
  const original = adapter.appendChat;
  adapter.appendChat = (...args) => { parsed += Buffer.byteLength(args[1]); return original(...args); };
  try {
    await sessionChatItemsWithProof(hub, thread, session);
    const cold = transferred, tail = event('task_started', { turn_id: 'z' }) + context('z') + message('user', 'é') + receipt('z', 'é');
    raw += tail;
    const result = await sessionChatItemsWithProof(hub, thread, session);
    assert.deepEqual(result.items, transcriptItems('codex', raw, thread, session.name));
    assert.equal(transferred - cold, Buffer.byteLength(tail));
    assert.equal(parsed, transferred);
    console.log(`Codex bytes cold transferred/parsed ${cold}/${cold}; warm transferred/parsed ${transferred - cold}/${parsed - cold}`);
  } finally { adapter.appendChat = original; }
});
