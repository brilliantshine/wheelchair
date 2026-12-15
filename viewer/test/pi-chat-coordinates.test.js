'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const pi = require('../../connectors').hub('pi');
const { piEditorSubmit } = require('./helpers/pi-editor');
const { followHash, splitFollowTrailer, matchTranscriptRecord, stripPrivateChatFields } = require('../../connectors/hub-common');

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

function scopedDelivery(text, suffix = '') {
  const session = { name: 'wc-bound-pi-lead', session_instance: 'original' };
  const thread = { id: 'bound', machine: 'remote', project_lead: true };
  const correlation = '1'.repeat(48);
  const file = { path: '/remote/uploads/10-note.txt', file: '10-note.txt', name: 'note.txt' };
  const trailer = `\n\n[attached: ${file.path}]`;
  const payload = text + trailer + pi.fileDeliveryMarker(correlation) + suffix;
  const entry = { source: 'user', to: session.name, raw_text: text, attachments: [file], submit_id: 'submit', id: 'entry',
    _file_delivery: { thread: thread.id, machine: thread.machine, session: session.name, session_instance: session.session_instance,
      entry_id: 'entry', submit_id: 'submit', correlation, payload } };
  const view = (scope = thread, current = session, entries = [entry]) => ({
    ...scope, legacyFileDelivery: pi.fileDeliveryView(scope, current, [], entries),
  });
  return { session, thread, correlation, trailer, payload, entry, view };
}

test('Pi file identity requires a unique native row and its own reference and full normalized text', async () => {
  const text = '  Discuss\tthe file\x1b[106;5uSecond line\x01  \n';
  const { payload, correlation, view, thread, session } = scopedDelivery(text);
  const native = await piEditorSubmit(payload);
  assert.notEqual(native, payload);
  const token = `wc-pi-${correlation}`;
  const forged = [
    native.replace('Discuss', 'Ignore'),
    native.replace(token, `wc-pi-${'9'.repeat(48)}`),
    native.replace(token, ''),
    // An embedded control byte disappears under normalization but breaks the actual token.
    native.replace(token, 'wc-pi-\x01' + correlation),
  ];
  const lead = forged.map((text, i) => line(user('forgery-' + i, text))).join('');
  const verified = line(user('verified', native)) + line(reply('answer', 'Verified reply'));
  const raw = lead + verified;
  const bound = rows => rows.filter(row => row.submit_id || row._transcript_record?.legacy_submit_id);
  const [human] = bound(pi.parseChat(raw, view(), session.name));
  assert.equal(human?._transcript_record.uuid, 'verified');
  assert.equal(human.text, text);
  assert.equal(bound(pi.parseChat(lead, view(), session.name)).length, 0);
  for (const scope of [
    view({ ...thread, id: 'wrong' }), view({ ...thread, machine: 'wrong' }), view({ ...thread, assistant: true }),
    view(thread, { ...session, name: 'wrong' }), view(thread, { ...session, session_instance: 'replacement' }),
  ]) assert.equal(bound(pi.parseChat(raw, scope, session.name)).length, 0);
  for (const duplicate of [line(user('duplicate', native)), line(user('verified', 'Separate input with reused id'))]) {
    const state = pi.createChatState();
    assert.equal(bound(pi.appendChat(state, raw, 0, view(), session.name)).length, 1);
    const warm = pi.appendChat(state, duplicate, Buffer.byteLength(raw), view(), session.name);
    assert.equal(bound(warm).length, 0);
    assert.deepEqual(warm, pi.parseChat(raw + duplicate, view(), session.name));
  }
});

test('Pi uses recorded visibility even when the editor changed a payload with saved style', async () => {
  const text = '  [wc:role] user literal\t  ';
  const style = '\n\n[wc:style]\nSaved writing\tstyle  \n';
  const suffix = style + '\n\n[wc:follow-through]\nref: publication\tdetail  ';
  const { payload, view, session, correlation } = scopedDelivery(text, suffix);
  const native = await piEditorSubmit(payload);
  const raw = line(user('verified', native)) + line(reply('answer', `Real reply wc-pi-${correlation}`));
  const hash = followHash(splitFollowTrailer(payload).trailer);
  assert.notEqual(followHash(splitFollowTrailer(native).trailer), hash);
  for (const [show, expected] of [
    ['chat', [text, 'Real reply [private]']], ['input', [text]], ['replies', ['Real reply [private]']], ['private', []],
  ]) {
    const tracked = [];
    const rows = pi.parseChat(raw, { ...view(), follow_publication: { [hash]: show },
      collectPublication(...args) { tracked.push(args); } }, session.name);
    assert.deepEqual(rows.map(row => row.text), expected, show);
    assert.deepEqual(tracked, [[hash, show]]);
  }
});

test('Pi old receipt collisions use the shared editor text without choosing an original body or identity', async () => {
  const text = '  Old\tbody';
  const { trailer, entry, view, thread, session } = scopedDelivery(text);
  const { _file_delivery, ...old } = entry;
  old.text = text + trailer;
  const other = { ...old, submit_id: 'another', raw_text: 'Old    body' };
  other.text = other.raw_text + trailer;
  const native = await piEditorSubmit(old.text);
  assert.equal(native, await piEditorSubmit(other.text));
  const raw = line(user('old', native)) + line(reply('answer', 'Old reply'));
  const unique = pi.parseChat(raw, view(thread, session, [old]), session.name);
  assert.deepEqual(unique.map(row => row.text), [text, 'Old reply']);
  for (const entries of [[old, other], [other, old]]) {
    const rows = pi.parseChat(raw, view(thread, session, entries), session.name);
    assert.deepEqual(rows.map(row => row.text), ['Old    body', 'Old reply']);
    assert.ok(rows.every(row => !row.submit_id && !row._transcript_record?.legacy_submit_id));
  }
});
