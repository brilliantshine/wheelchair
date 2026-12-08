'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sessionChatItemsWithProof, transcriptItems } = require('../app/chat');

const line = value => JSON.stringify(value) + '\n';
const human = text => line({ type: 'user', origin: { kind: 'human' }, message: { content: text }, timestamp: '2025-01-01T00:00:00Z' });
const assistant = text => line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text }] } });

test('a stale chat snapshot appends private and public tails using saved visibility', async () => {
  const { appendTrailer } = require('../app/follow-through-publication.js');
  const thread = { id: 'private-tail', machine: 'm' };
  const session = { name: 'lead', cli: 'claude' };
  const current = { ...thread };
  let raw = human('Public request') + assistant('Public reply');
  const reads = [];
  const hub = {
    readSnapshot: async () => current,
    async call(_machine, route) {
      const start = Number(new URL(route, 'http://test').searchParams.get('offset'));
      reads.push(start);
      return { gen: 'g', start, end: Buffer.byteLength(raw), data: Buffer.from(raw).subarray(start).toString() };
    },
  };
  await sessionChatItemsWithProof(hub, thread, session);
  const prefixBytes = Buffer.byteLength(raw);
  raw += human(appendTrailer(current, 'Continue.', { show: 'private', ref: 'private-refill' })) + assistant('Private reply');
  const result = await sessionChatItemsWithProof(hub, thread, session);
  assert.deepEqual(reads, [0, prefixBytes]);
  assert.deepEqual(result.items.map(item => item.text), ['Public request', 'Public reply']);

  const updatedThread = { ...current, follow_publication: { ...current.follow_publication } };
  const nextPrefix = Buffer.byteLength(raw);
  const publicInput = appendTrailer(current, 'Next request', { show: 'chat', ref: 'public-input' });
  raw += human(publicInput) + assistant('Next reply');
  const next = await sessionChatItemsWithProof(hub, current, session);
  assert.deepEqual(reads, [0, prefixBytes, nextPrefix]);
  assert.deepEqual(next.items.map(item => item.text), ['Public request', 'Public reply', 'Next request', 'Next reply']);

  // A change in a cached turn's own visibility, unlike a new trailer, requires a full read.
  const previous = { ...updatedThread, follow_publication: { ...current.follow_publication } };
  appendTrailer(current, 'Next request', { show: 'private', ref: 'public-input' });
  const modified = await sessionChatItemsWithProof(hub, previous, session);
  assert.equal(reads.at(-1), 0);
  assert.deepEqual(modified.items.map(item => item.text), ['Public request', 'Public reply']);
});

test('a full read awaiting visibility cannot replace a newer transcript generation', async () => {
  const { appendTrailer } = require('../app/follow-through-publication.js');
  const thread = { id: 'private-reset', machine: 'm' };
  const session = { name: 'lead', cli: 'claude' };
  const older = human(appendTrailer(thread, 'Old request', { show: 'chat', ref: 'old-input' }));
  const newer = human('Current request');
  const frame = (gen, data) => ({ gen, data, start: 0, end: Buffer.byteLength(data) });
  let enter;
  let release;
  let calls = 0;
  const lookupStarted = new Promise(resolve => { enter = resolve; });
  const lookupHeld = new Promise(resolve => { release = resolve; });
  const hub = {
    async call() { return ++calls === 1 ? frame('old', older) : frame('new', newer); },
    async readSnapshot() { enter(); await lookupHeld; return thread; },
  };
  const delayed = sessionChatItemsWithProof(hub, thread, session);
  await lookupStarted;
  const current = await sessionChatItemsWithProof(hub, thread, session);
  release();
  const late = await delayed;
  assert.equal(current.proved, true);
  assert.equal(late.proved, false);
  assert.deepEqual(late.items.map(item => item.text), ['Current request']);
  assert.equal(hub.transcripts.get('m/lead').gen, 'new');
});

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

test('a delayed full generation cannot overwrite a newer transcript reset proof', async () => {
  const { sessionChatItemsWithProof } = require('../app/chat.js');
  const line = (text) => JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: text } }) + '\n';
  const frame = (gen, data) => ({ gen, data, start: 0, end: Buffer.byteLength(data) });
  let release, entered;
  const gate = new Promise((resolve) => { release = resolve; });
  const started = new Promise((resolve) => { entered = resolve; });
  let reads = 0;
  const hub = {
    async call() {
      reads++;
      if (reads === 1) return frame('before', line('Before reset'));
      if (reads === 2) { entered(); await gate; return frame('before', line('Before reset') + line('Delayed old reply')); }
      return frame('after', line('Current reset history'));
    },
  };
  const thread = { id: 'reset-race', machine: 'm' };
  const session = { cli: 'claude', live: true, name: 'wc-reset-race-lead' };
  await sessionChatItemsWithProof(hub, thread, session);
  const oldRead = sessionChatItemsWithProof(hub, thread, session);
  await started;
  const current = await sessionChatItemsWithProof(hub, thread, session);
  release();
  assert.equal(current.proved, true);
  const late = await oldRead;
  assert.equal(late.proved, false);
  assert.deepEqual(late.items.map((item) => item.text), ['Current reset history']);
  assert.equal(hub.transcripts.get('m/wc-reset-race-lead').gen, 'after');
});

test('overlapping proved tails apply a shared record once without reading the prefix again', async () => {
  const { sessionChatItemsWithProof } = require('../app/chat.js');
  const line = (text) => JSON.stringify({ type: 'user', origin: { kind: 'human' }, message: { content: text } }) + '\n';
  const prefix = line('Original');
  const first = line('Shared tail é');
  const second = line('Only in the longer response');
  const start = Buffer.byteLength(prefix);
  const frame = (data, start) => ({ gen: 'g1', data, start, end: start + Buffer.byteLength(data) });
  const calls = [];
  let enter, release;
  const ready = new Promise((resolve) => { enter = resolve; });
  const gate = new Promise((resolve) => { release = resolve; });
  const hub = { async call(_machine, route) {
    calls.push(route);
    if (calls.length === 1) return frame(prefix, 0);
    if (calls.length === 2) { enter(); await gate; return frame(first + second, start); }
    return frame(first, start);
  } };
  const thread = { id: 'tail-overlap', machine: 'm' };
  const session = { name: 'wc-tail-overlap-lead', cli: 'claude', live: true };
  await sessionChatItemsWithProof(hub, thread, session);
  const delayed = sessionChatItemsWithProof(hub, thread, session);
  await ready;
  const quick = await sessionChatItemsWithProof(hub, thread, session);
  release();
  const extended = await delayed;
  assert.equal(calls.length, 3);
  assert.ok(calls.slice(1).every((call) => call.includes(`tail=1&offset=${start}`)));
  assert.deepEqual(quick.items.map((item) => item.text), ['Original', 'Shared tail é']);
  assert.deepEqual(extended.items.map((item) => item.text), ['Original', 'Shared tail é', 'Only in the longer response']);
  assert.equal(hub.transcripts.get('m/wc-tail-overlap-lead').end, Buffer.byteLength(prefix + first + second));
  assert.equal(extended.proved, true);
});
