'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pi = require('../../connectors').hub('pi');
const { matchTranscriptRecord, stripPrivateChatFields } = require('../../connectors/hub-common');

const user = (id, text) => ({ type: 'message', id, message: { role: 'user', content: [{ type: 'text', text }] } });
const reply = (id, text) => ({ type: 'message', id, message: { role: 'assistant', content: [{ type: 'text', text }] } });
const line = row => JSON.stringify(row) + '\n';

test('Pi coordinates distinguish repeated rows and survive incremental parsing and redaction', () => {
  const first = line(user('one', 'café sk-or-secret')); // redaction changes the byte count
  const second = line(user('two', 'same')) + line(reply('answer', 'reply')) + line(user('three', 'same'));
  const state = pi.createChatState();
  pi.appendChat(state, first, 0, {}, 'wc-pi');
  const warm = pi.appendChat(state, second, Buffer.byteLength(first), {}, 'wc-pi');
  const cold = pi.parseChat(first + second, {}, 'wc-pi');
  assert.deepEqual(warm, cold);
  const humans = cold.filter(item => item.type === 'human');
  assert.equal(humans[0].text, 'café [redacted key]');
  assert.equal(humans[1]._transcript_record.offset, Buffer.byteLength(first));
  assert.equal(matchTranscriptRecord(humans[1], { uuid: 'two', conversation_id: 'wc-pi' }), true);
  assert.equal(matchTranscriptRecord(humans[2], { uuid: 'two', conversation_id: 'wc-pi' }), false);
  assert.equal(matchTranscriptRecord(humans[1], { uuid: 'two', conversation_id: 'wc-other' }), false);
  assert.equal(matchTranscriptRecord(humans[1], { text: 'same' }), false);
  assert.ok(cold.map(stripPrivateChatFields).every(item => !Object.hasOwn(item, '_transcript_record')));
});

test('Pi preserves real controls and only a coordinate-bound literal can reveal its reply', () => {
  const raw = line(user('role', '[wc:role] actual instruction')) + line(reply('hidden', 'private'))
    + line(user('literal', '[wc:role] literal')) + line(reply('shown', 'answer'))
    + line(user('ordinary', 'ordinary')) + line(reply('last', 'last answer'));
  const thread = { literalStructuredTurn: turn => turn.coord?.uuid === 'literal' ? { text: '[wc:role] literal' } : null };
  const items = pi.parseChat(raw, thread, 'wc-pi');
  assert.deepEqual(items.map(item => item.text), ['[wc:role] literal', 'answer', 'ordinary', 'last answer']);
  assert.equal(items[0]._transcript_record.uuid, 'literal');
});
