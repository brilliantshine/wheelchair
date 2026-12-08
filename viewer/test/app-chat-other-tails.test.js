'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const connectors = require('../../connectors');
const line = row => JSON.stringify(row) + '\n';
const thread = { id: 't' };
const stamp = '2025-01-01T00:00:00Z';

const cases = {
  agy: [
    [{ type: 'USER_INPUT', content: 'héllo', timestamp: stamp }, { type: 'PLANNER_RESPONSE', content: 'first', tool_calls: [{ name: 'shell', args: 'run' }] }],
    [{ type: 'USER_INPUT', content: 'next' }, { type: 'PLANNER_RESPONSE', content: 'second' }],
    [{ type: 'GENERIC', content: 'Completed At: today\ndone' }],
  ],
  kimi: [
    [{ type: 'turn.prompt', origin: { kind: 'user' }, input: 'héllo', turnId: 7, time: 1000 }, { type: 'context.append_loop_event', event: { type: 'content.part', stepUuid: 's', part: { type: 'text', text: 'first' } } }, { type: 'context.append_loop_event', event: { type: 'tool.call', toolCallId: 'c', name: 'shell', args: 'run' } }],
    [{ type: 'turn.prompt', origin: { kind: 'user' }, input: 'next', turnId: 8 }, { type: 'context.append_loop_event', event: { type: 'content.part', stepUuid: 't', part: { type: 'text', text: 'second' } } }],
    [{ type: 'context.append_loop_event', event: { type: 'content.part', stepUuid: 's', part: { type: 'text', text: ' continued' } } }, { type: 'context.append_loop_event', event: { type: 'tool.result', toolCallId: 'c', result: { output: 'done' } } }],
  ],
  pi: [
    [{ type: 'message', timestamp: stamp, message: { role: 'user', content: 'héllo' } }, { type: 'message', message: { role: 'assistant', content: [{ type: 'text', text: 'first' }, { type: 'toolCall', id: 'c', name: 'shell', arguments: 'run' }] } }],
    [{ type: 'message', message: { role: 'user', content: 'next' } }, { type: 'message', message: { role: 'assistant', content: 'second' } }],
    [{ type: 'message', message: { role: 'toolResult', toolCallId: 'c', content: 'done sk-or-secret' } }],
  ],
};

for (const [cli, chunks] of Object.entries(cases)) {
  test(`${cli} incremental turns match fresh parse with late results`, () => {
    const adapter = connectors.hub(cli), state = adapter.createChatState();
    let raw = '';
    for (const rows of chunks) {
      const tail = rows.map(line).join('');
      const items = adapter.appendChat(state, tail, Buffer.byteLength(raw), thread, 'lead');
      raw += tail;
      assert.deepEqual(items, adapter.parseChat(raw, thread, 'lead'));
    }
    const items = adapter.parseChat(raw, thread, 'lead');
    assert.match(items.find(item => item.type === 'tool').detail, /done/);
    assert.deepEqual(items.filter(item => item.type === 'assistant').map(item => item.id), ['lead#0', 'lead#1']);
    if (cli !== 'kimi') assert.equal(items.find(item => item.text === 'next').at, stamp);
    if (cli !== 'pi') {
      const humans = items.filter(item => item.type === 'human');
      assert.equal(humans[1]._transcript_record.offset, Buffer.byteLength(chunks[0].map(line).join('')));
      assert.equal(humans[1]._transcript_record.ordinal, 1);
    }
  });
}
