'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sessionChatItemsWithProof, transcriptItems } = require('../app/chat');

const line = value => JSON.stringify(value) + '\n';
const human = text => line({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: '2025-01-01T00:00:00Z' });
const assistant = text => line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });

test('Claude tail equals fresh parsing at reported scale, including earlier tool results', async () => {
  const thread = { id: 't', machine: 'm' }, session = { name: 'lead', cli: 'claude' };
  const call = line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'c', name: 'shell', input: 'x' }] } });
  let raw = human('same') + call + (human('same') + assistant('x'.repeat(990))).repeat(14500);
  let transferred = 0, parsed = 0;
  const hub = { call: async (_machine, route) => {
    const q = new URL(route, 'http://test').searchParams;
    const end = Buffer.byteLength(raw), offset = Number(q.get('offset'));
    const start = q.get('tail') === '1' ? offset : 0;
    const data = Buffer.from(raw).subarray(start).toString(); transferred += Buffer.byteLength(data);
    return { gen: 'g', start, end, data };
  } };
  const original = require('../../connectors').hub('claude').appendChat;
  const adapter = require('../../connectors').hub('claude');
  adapter.appendChat = (...args) => { parsed += Buffer.byteLength(args[1]); return original(...args); };
  try {
    await sessionChatItemsWithProof(hub, thread, session);
    const cold = transferred;
    const tail = line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'c', content: 'done' }] } }) + human('same') + assistant('finish');
    raw += tail;
    const result = await sessionChatItemsWithProof(hub, thread, session);
    assert.deepEqual(result.items, transcriptItems('claude', raw, thread, session.name));
    assert.equal(transferred - cold, Buffer.byteLength(tail));
    assert.equal(parsed, transferred);
    console.log(`Claude bytes cold transferred/parsed ${cold}/${cold}; warm transferred/parsed ${transferred - cold}/${parsed - cold}`);
  } finally { adapter.appendChat = original; }
});

test('old machine without start requests a full replacement and overlapping reads do not append stale state', async () => {
  const thread = { id: 't', machine: 'm' }, session = { name: 'lead', cli: 'claude' };
  let raw = human('one'), calls = [];
  const hub = { call: async (_m, route) => { calls.push(route); return { gen: 'g', end: Buffer.byteLength(raw), data: raw }; } };
  await sessionChatItemsWithProof(hub, thread, session);
  raw += human('two');
  assert.deepEqual((await sessionChatItemsWithProof(hub, thread, session)).items, transcriptItems('claude', raw, thread, session.name));
  assert.equal(calls.length, 3);
});
