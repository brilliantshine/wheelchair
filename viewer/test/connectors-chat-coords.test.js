'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const connectors = require('../../connectors');
const { stripPrivateChatFields, matchTranscriptRecord, transcriptRowRecords } = require('../../connectors/hub-common');

function jsonlWithOffsets(rows) {
  const lines = rows.map((row) => JSON.stringify(row));
  const raw = lines.join('\n') + '\n';
  const offsets = [];
  let pos = 0;
  for (const line of lines) {
    offsets.push(pos);
    pos += Buffer.byteLength(line, 'utf8') + 1;
  }
  return { raw, offsets };
}

test('Codex parseChat maps response_item and unique same-turn user_message / item_completed(UserMessage) offsets without matching earlier or later identical prompts', () => {
  const rows = [
    { timestamp: '2026-12-06T00:00:00Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't0' } },
    { timestamp: '2026-12-06T00:00:00Z', type: 'turn_context', payload: { turn_id: 't0' } },
    { timestamp: '2026-12-06T00:00:00Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '[wc:role] lead instructions — café' }] } },
    { timestamp: '2026-12-06T00:00:01Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't0' } },

    // Earlier identical prompt in t1
    { timestamp: '2026-12-06T00:01:00Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't1' } },
    { timestamp: '2026-12-06T00:01:00Z', type: 'turn_context', payload: { turn_id: 't1' } },
    { timestamp: '2026-12-06T00:01:00Z', type: 'event_msg', payload: { type: 'user_message', message: 'Deploy now' } },
    { timestamp: '2026-12-06T00:01:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Deploy now' }] } },
    { timestamp: '2026-12-06T00:01:02Z', type: 'event_msg', payload: { type: 'item_completed', turn_id: 't1', item: { type: 'UserMessage', content: [{ type: 'input_text', text: 'Deploy now' }] } } },
    { timestamp: '2026-12-06T00:01:03Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'First deploy.' }] } },
    { timestamp: '2026-12-06T00:01:04Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't1' } },

    // Target identical prompt in t2 (user_message before turn_context, item_completed after response_item)
    { timestamp: '2026-12-06T00:02:00Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't2' } },
    { timestamp: '2026-12-06T00:02:00Z', type: 'event_msg', payload: { type: 'user_message', message: 'Deploy now' } },
    { timestamp: '2026-12-06T00:02:00Z', type: 'turn_context', payload: { turn_id: 't2' } },
    { timestamp: '2026-12-06T00:02:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Deploy now' }] } },
    { timestamp: '2026-12-06T00:02:02Z', type: 'event_msg', payload: { type: 'item_completed', turn_id: 't2', item: { type: 'UserMessage', content: [{ type: 'input_text', text: 'Deploy now' }] } } },
    { timestamp: '2026-12-06T00:02:03Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Second deploy.' }] } },
    { timestamp: '2026-12-06T00:02:04Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't2' } },

    // Later identical prompt in t3
    { timestamp: '2026-12-06T00:03:00Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't3' } },
    { timestamp: '2026-12-06T00:03:00Z', type: 'turn_context', payload: { turn_id: 't3' } },
    { timestamp: '2026-12-06T00:03:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Deploy now' }] } },
    { timestamp: '2026-12-06T00:03:02Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't3' } },
  ];
  const { raw, offsets } = jsonlWithOffsets(rows);
  const items = connectors.hub('codex').parseChat(raw, {}, 'wc-x-lead');
  const humans = items.filter((item) => item.type === 'human');
  assert.equal(humans.length, 3);
  assert.deepEqual(humans.map((h) => h.text), ['Deploy now', 'Deploy now', 'Deploy now']);

  // Receipt matched against item_completed/UserMessage in t2 links ONLY to humans[1]
  const receiptByItemCompleted = { offset: offsets[15], turn_id: 't2' };
  assert.equal(matchTranscriptRecord(humans[0], receiptByItemCompleted), false);
  assert.equal(matchTranscriptRecord(humans[1], receiptByItemCompleted), true);
  assert.equal(matchTranscriptRecord(humans[2], receiptByItemCompleted), false);

  // Receipt matched against user_message in t2 links ONLY to humans[1]
  const receiptByUserMessage = { offset: offsets[12], turn_id: 't2' };
  assert.equal(matchTranscriptRecord(humans[0], receiptByUserMessage), false);
  assert.equal(matchTranscriptRecord(humans[1], receiptByUserMessage), true);
  assert.equal(matchTranscriptRecord(humans[2], receiptByUserMessage), false);

  // Receipt matched against response_item in t2 links ONLY to humans[1]
  const receiptByResponseItem = { offset: offsets[14], turn_id: 't2' };
  assert.equal(matchTranscriptRecord(humans[0], receiptByResponseItem), false);
  assert.equal(matchTranscriptRecord(humans[1], receiptByResponseItem), true);
  assert.equal(matchTranscriptRecord(humans[2], receiptByResponseItem), false);

  // Negative: wrong turn_id with same offset, turn_id-only without occurrence coordinate, or text-only never matches
  assert.equal(matchTranscriptRecord(humans[1], { offset: offsets[14], turn_id: 't99' }), false);
  assert.equal(matchTranscriptRecord(humans[1], { turn_id: 't2' }), false);
  assert.equal(matchTranscriptRecord(humans[1], { text: 'Deploy now' }), false);

  // Assistant replies and stripped items carry no _transcript_record
  const assistants = items.filter((item) => item.type === 'assistant');
  assert.equal(assistants.every((a) => !Object.hasOwn(a, '_transcript_record')), true);
  const stripped = items.map(stripPrivateChatFields);
  assert.equal(stripped.every((item) => !Object.hasOwn(item, '_transcript_record')), true);
});

test('Codex parseChat rejects non-unique duplicate user_message offsets inside the same turn interval', () => {
  const rows = [
    { timestamp: '2026-12-06T00:00:00Z', type: 'event_msg', payload: { type: 'task_started', turn_id: 't-dup' } },
    { timestamp: '2026-12-06T00:00:00Z', type: 'turn_context', payload: { turn_id: 't-dup' } },
    { timestamp: '2026-12-06T00:00:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Same text' }] } },
    { timestamp: '2026-12-06T00:00:02Z', type: 'event_msg', payload: { type: 'user_message', message: 'Same text' } },
    { timestamp: '2026-12-06T00:00:03Z', type: 'event_msg', payload: { type: 'user_message', message: 'Same text' } },
    { timestamp: '2026-12-06T00:00:04Z', type: 'event_msg', payload: { type: 'task_complete', turn_id: 't-dup' } },
  ];
  const { raw, offsets } = jsonlWithOffsets(rows);
  const [human] = connectors.hub('codex').parseChat(raw, {}, 'wc-x-lead');
  assert.equal(matchTranscriptRecord(human, { offset: offsets[2], turn_id: 't-dup' }), true);
  assert.equal(matchTranscriptRecord(human, { offset: offsets[3], turn_id: 't-dup' }), false);
  assert.equal(matchTranscriptRecord(human, { offset: offsets[4], turn_id: 't-dup' }), false);
});

test('Claude parseChat exposes uuid, byte offset, and sessionId while excluding task notifications and report rows', () => {
  const rows = [
    { type: 'user', uuid: 'u-0', sessionId: 'sess-a', origin: { kind: 'human' }, message: { role: 'user', content: 'Check status' } },
    { type: 'assistant', uuid: 'a-0', sessionId: 'sess-a', message: { role: 'assistant', content: [{ type: 'text', text: 'Report 1' }] } },
    { type: 'attachment', uuid: 'att-task', sessionId: 'sess-a', attachment: { type: 'queued_command', prompt: '<task-notification>bg</task-notification>', commandMode: 'task-notification', origin: { kind: 'task-notification' } } },
    { type: 'attachment', uuid: 'u-1', sessionId: 'sess-a', attachment: { type: 'queued_command', prompt: 'Check status', commandMode: 'prompt', origin: { kind: 'human' } } },
    { type: 'assistant', uuid: 'a-1', sessionId: 'sess-a', message: { role: 'assistant', content: [{ type: 'text', text: 'Report 2' }] } },
  ];
  const { raw, offsets } = jsonlWithOffsets(rows);
  const items = connectors.hub('claude').parseChat(raw, {}, 'wc-x-lead');
  const humans = items.filter((item) => item.type === 'human');
  assert.equal(humans.length, 2);
  assert.deepEqual(items.map((item) => [item.type, item.text]), [
    ['human', 'Check status'],
    ['assistant', 'Report 1'],
    ['human', 'Check status'],
    ['assistant', 'Report 2'],
  ]);

  assert.equal(matchTranscriptRecord(humans[0], { uuid: 'u-1', offset: offsets[3], session_id: 'sess-a' }), false);
  assert.equal(matchTranscriptRecord(humans[1], { uuid: 'u-1', offset: offsets[3], session_id: 'sess-a' }), true);
  assert.equal(matchTranscriptRecord(humans[1], { uuid: 'u-other', offset: offsets[3], session_id: 'sess-a' }), false);
  assert.equal(matchTranscriptRecord(humans[1], { uuid: 'u-1', session_id: 'sess-other' }), false);
  assert.equal(matchTranscriptRecord(humans[1], { text: 'Check status' }), false);
  assert.equal(matchTranscriptRecord(items[1], { uuid: 'a-0' }), false);
});

test('Claude shows a condensed reply without renumbering other replies or showing reasoning', () => {
  const said = (uuid, block, extra = {}) => ({ type: 'assistant', uuid, sessionId: 'sess-a', ...extra, message: { role: 'assistant', content: [block] } });
  const { raw } = jsonlWithOffsets([
    { type: 'user', uuid: 'u-0', sessionId: 'sess-a', origin: { kind: 'human' }, message: { role: 'user', content: 'Status?' } },
    said('a-0', { type: 'text', text: 'First' }),
    said('a-1', { type: 'thinking', thinking: 'private reasoning' }),
    said('a-2', { type: 'thinking', thinking: 'Shortened answer\n\n' }, { staysIfReplyIsCut: true }),
    said('a-3', { type: 'text', text: 'Last' }),
  ]);
  const replies = connectors.hub('claude').parseChat(raw, {}, 'lead').filter(item => item.type === 'assistant');
  assert.deepEqual(replies.map(item => [item.id, item.text]), [['lead#0', 'First'], ['lead#a-2', 'Shortened answer'], ['lead#1', 'Last']]);
});

test('Antigravity and Kimi preserve original transcript row occurrences across identical prompts and transcript unavailability/restoration', () => {
  const agyRows = [
    { type: 'USER_INPUT', conversationId: 'conv-1', content: 'Run build', created_at: '2026-12-06T00:00:00Z' },
    { type: 'PLANNER_RESPONSE', content: 'Built 1', created_at: '2026-12-06T00:00:01Z' },
    { type: 'USER_INPUT', conversationId: 'conv-1', content: '<USER_REQUEST>/compact</USER_REQUEST>', created_at: '2026-12-06T00:00:02Z' },
    { type: 'USER_INPUT', conversationId: 'conv-1', content: 'Run build', created_at: '2026-12-06T00:00:03Z' },
    { type: 'PLANNER_RESPONSE', content: 'Built 2', created_at: '2026-12-06T00:00:04Z' },
  ];
  const agy = jsonlWithOffsets(agyRows);
  // Simulate transcript unavailability then restoration
  assert.deepEqual(connectors.hub('agy').parseChat('', {}, 'wc-x-lead'), []);
  const agyItems = connectors.hub('agy').parseChat(agy.raw, {}, 'wc-x-lead');
  const agyHumans = agyItems.filter((item) => item.type === 'human');
  assert.equal(agyHumans.length, 2);
  assert.equal(agyHumans[0]._transcript_record.ordinal, 0);
  assert.equal(agyHumans[1]._transcript_record.ordinal, 2);
  assert.equal(matchTranscriptRecord(agyHumans[0], { offset: agy.offsets[3], conversation_id: 'conv-1' }), false);
  assert.equal(matchTranscriptRecord(agyHumans[1], { offset: agy.offsets[3], conversation_id: 'conv-1' }), true);
  assert.equal(matchTranscriptRecord(agyHumans[1], { offset: agy.offsets[3], conversation_id: 'conv-other' }), false);

  const kimiRows = [
    { type: 'turn.prompt', origin: { kind: 'user' }, turnId: 0, input: [{ type: 'text', text: 'Fix lint' }], time: 1000 },
    { type: 'turn.prompt', origin: { kind: 'user' }, agentId: 'sub', turnId: 99, input: [{ type: 'text', text: 'Subagent' }], time: 1500 },
    { type: 'turn.prompt', origin: { kind: 'user' }, turnId: 1, input: [{ type: 'text', text: 'Fix lint' }], time: 2000 },
  ];
  const kimi = jsonlWithOffsets(kimiRows);
  const kimiItems = connectors.hub('kimi').parseChat(kimi.raw, {}, 'wc-x-lead');
  const kimiHumans = kimiItems.filter((item) => item.type === 'human');
  assert.equal(kimiHumans.length, 3);
  assert.equal(matchTranscriptRecord(kimiHumans[0], { offset: kimi.offsets[2], turn_id: 1 }), false);
  assert.equal(matchTranscriptRecord(kimiHumans[2], { offset: kimi.offsets[2], turn_id: 1 }), true);
  assert.equal(kimiHumans[2]._transcript_record.ordinal, 1);

  // transcriptRowRecords computes exact UTF-8 byte offsets
  const records = transcriptRowRecords(agy.raw);
  assert.deepEqual(records.map((r) => r.offset), agy.offsets);
});

test('Pi parseChat includes a private native coordinate', () => {
  const raw = JSON.stringify({ type: 'message', id: 'm1', message: { role: 'user', content: [{ type: 'text', text: 'Hello Pi' }] } }) + '\n';
  const items = connectors.hub('pi').parseChat(raw, {}, 'wc-x-lead');
  assert.equal(items.length, 1);
  assert.equal(items[0].text, 'Hello Pi');
  assert.equal(items[0]._transcript_record.uuid, 'm1');
  assert.equal(items[0]._transcript_record.conversation_id, 'wc-x-lead');
});

test('literal receipt never overrides trusted private publication', () => {
  const { renderTurn, FOLLOW_MARKER, followHash } = require('../../connectors/hub-common.js');
  const trailer = FOLLOW_MARKER + 'private proof';
  const thread = { literalStructuredTurn: () => ({ text: 'public' }), follow_publication: { [followHash(trailer)]: 'private' } };
  const turn = { human: '[wc:role] literal' + trailer, replies: [{ type: 'assistant', text: 'secret' }], coord: { offset: 1 } };
  assert.deepEqual(renderTurn(turn, thread), []);
  assert.equal(turn.repliesHidden, true);
});

test('literal receipt publishes its display text even when merge has no receipt', () => {
  const { renderTurn } = require('../../connectors/hub-common.js');
  const turn = { human: '[wc:role] hello\n\n[attached: /private/file]\n\n[wc:style]\nprivate style', replies: [{ type: 'assistant', text: 'answer' }], coord: { offset: 1 } };
  const rows = renderTurn(turn, { literalStructuredTurn: () => ({ text: '[wc:role] hello' }) });
  assert.deepEqual(rows.map(row => row.text), ['[wc:role] hello', 'answer']);
});

test('recorded input-only visibility keeps the literal body and hides its reply', () => {
  const { renderTurn, FOLLOW_MARKER, followHash } = require('../../connectors/hub-common.js');
  const trailer = FOLLOW_MARKER + 'ref: input-only';
  const turn = { human: '[wc:role] literal' + trailer, replies: [{ type: 'assistant', text: 'private reply' }], coord: { offset: 1 } };
  const rows = renderTurn(turn, { literalStructuredTurn: () => ({ text: '[wc:role] literal' }), follow_publication: { [followHash(trailer)]: 'input' } });
  assert.deepEqual(rows.map(row => row.text), ['[wc:role] literal']);
});

test('Claude stream inputs group replies only in their native conversation', () => {
  const parser = connectors.hub('claude');
  const session = { name: 'lead', cli: 'claude', transport: 'native', cli_session_id: 'c' };
  const thread = { sessions: [session] };
  const input = (uuid, content) => ({ type: 'user', entrypoint: 'sdk-cli', turnOrigin: 'sdk', rowSource: 'local',
    promptSource: 'sdk', uuid, sessionId: 'c', message: { role: 'user', content } });
  const reply = content => ({ type: 'assistant', message: { role: 'assistant', content } });
  const { raw } = jsonlWithOffsets([input('init', '[wc:role] private'), reply('hidden'),
    input('a', 'hello'), reply('one'), input('b', 'hello'), reply('two')]);
  const items = parser.parseChat(raw, thread, 'lead');
  assert.deepEqual(items.map(i => i.text), ['hello', 'one', 'hello', 'two']);
  assert.deepEqual(items.filter(i => i.type === 'human').map(i => i._transcript_record.uuid), ['a', 'b']);
  for (const changes of [{ transport: 'tmux' }, { cli_session_id: 'other' }, { name: 'other' }])
    assert.deepEqual(parser.parseChat(raw, { sessions: [{ ...session, ...changes }] }, 'lead'), []);
  for (const changes of [{ rowSource: 'harness' }, { isMeta: true }, { isSidechain: true }, { isSynthetic: true },
    { message: { role: 'user', content: [{ type: 'tool_result', content: 'private' }] } }]) {
    const rows = jsonlWithOffsets([{ ...input('x', 'notice'), ...changes }, reply('hidden')]);
    assert.deepEqual(parser.parseChat(rows.raw, thread, 'lead'), []);
  }
});
