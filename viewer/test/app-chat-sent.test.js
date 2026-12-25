'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const { makeTemp } = require('../../test-support/run-dir');
const common = require('../../connectors/hub-common');
const { mergeDurableSentItems } = require('../app/chat-sent');

// Frozen slow reference preserves the original insertion and matching rules.
const { stripStyleTrailer, renderTurn, matchTranscriptRecord, stripPrivateChatFields } = common;
function bindingCompatibleWithSession(entry, origSession) {
  const b = entry?.receipt_binding;
  if (!b || !origSession) return true;
  if (b.pane_generation != null && origSession.pane_generation != null && b.pane_generation !== origSession.pane_generation) return false;
  if (b.session_instance != null && origSession.session_instance != null && b.session_instance !== origSession.session_instance) return false;
  if (b.cli_session_id && origSession.cli_session_id && b.cli_session_id !== origSession.cli_session_id) return false;
  if (b.codex_thread_id && origSession.codex_thread_id && b.codex_thread_id !== origSession.codex_thread_id) return false;
  if (b.agy_conversation_id && origSession.agy_conversation_id && b.agy_conversation_id !== origSession.agy_conversation_id) return false;
  return true;
}

async function slowMergeDurableSentItems(hub, thread, transcriptItemsList) {
  const spilled = typeof hub?.state?.readSent === 'function'
    ? await hub.state.readSent(thread.id).catch(() => [])
    : [];
  const combined = [...spilled, ...(thread.sent || [])];
  if (!combined.length) return transcriptItemsList.map(stripPrivateChatFields);

  const byKey = new Map();
  for (const entry of combined) {
    if (!entry || !entry.submit_id) continue;
    if (entry.source === 'consultation' || entry.source === 'context' || entry.private_secret_notice) continue;
    const key = entry.submit_id;
    const prev = byKey.get(key);
    if (!prev) {
      byKey.set(key, {
        ...entry,
        visible_text: stripStyleTrailer(entry.visible_text || entry.text),
      });
    } else {
      byKey.set(key, {
        ...prev,
        ...entry,
        queue_id: entry.queue_id || prev.queue_id,
        visible_text: stripStyleTrailer(entry.visible_text || prev.visible_text || entry.text || prev.text),
        account: entry.account || prev.account,
        style_version: entry.style_version ?? prev.style_version,
        transcript_record: entry.transcript_record || prev.transcript_record,
        receipt_binding: entry.receipt_binding || prev.receipt_binding,
      });
    }
  }
  const durableEntries = [...byKey.values()];
  if (!durableEntries.length) return transcriptItemsList.map(stripPrivateChatFields);

  const result = transcriptItemsList.map((item) => ({ ...item }));
  const originalItems = new Set(result);
  const coordMap = thread._receipt_transcript_records || {};
  const sessionByName = new Map((thread.sessions || []).map((s) => [s.name, s]));
  const usedItems = new Set();

  for (const entry of durableEntries) {
    const rendered = renderTurn({ human: stripStyleTrailer(entry.visible_text || entry.text), replies: [], at: entry.at }, thread);
    if (!rendered.length) continue;
    const row = rendered[0];
    const stableId = entry.queue_id || entry.submit_id;
    const coord = entry.transcript_record || coordMap[entry.submit_id] || null;
    const origSession = entry.to ? sessionByName.get(entry.to) : null;
    const convFallback = entry.receipt_binding?.cli_session_id
      || entry.receipt_binding?.agy_conversation_id
      || origSession?.cli_session_id
      || origSession?.agy_conversation_id
      || null;
    const matchTarget = coord && !coord.conversation_id && !coord.session_id && convFallback
      ? { ...coord, conversation_id: convFallback }
      : coord;
    const matched = matchTarget && bindingCompatibleWithSession(entry, origSession)
      ? result.find((item) => {
          if (!originalItems.has(item) || usedItems.has(item)) return false;
          if (entry.to && item.session && item.session !== entry.to) return false;
          return matchTranscriptRecord(item, matchTarget);
        })
      : null;

    if (matched) {
      usedItems.add(matched);
      if (stableId) matched.id = stableId;
      if (entry.queue_id) matched.queue_id = entry.queue_id;
      matched.submit_id = entry.submit_id;
      continue;
    }

    const durableRow = {
      ...row,
      id: stableId,
      ...(entry.queue_id ? { queue_id: entry.queue_id } : {}),
      submit_id: entry.submit_id,
      ...(entry.to ? { to: entry.to } : {}),
    };
    const when = Date.parse(durableRow.at);
    const insertAt = Number.isFinite(when)
      ? result.findIndex((item) => Date.parse(item.at) > when)
      : -1;
    if (insertAt < 0) result.push(durableRow);
    else result.splice(insertAt, 0, durableRow);
  }

  return result.map(stripPrivateChatFields);
}


test('durable inputs reuse a proved spill and match legacy on a warm append', async (t) => {
  const dir = await makeTemp('chat-sent');
  const file = path.join(dir, 'spill.jsonl');
  const base = Date.parse('2025-01-01T00:00:00Z');
  const at = (n) => new Date(base + n * 1000).toISOString();
  const rows = Array.from({ length: 700 }, (_, i) => ({ type: 'human', text: 'same text', at: at((i * 71) % 700), session: i % 2 ? 'a' : 'b', _transcript_record: { offset: i, conversation_id: 'conv' } }));
  const sent = Array.from({ length: 500 }, (_, i) => ({ submit_id: `s${i}`, text: 'same text', at: at((i * 43) % 750), ...(i < 300 ? { transcript_record: { offset: i, conversation_id: 'conv' } } : {}) }));
  sent.push({ submit_id: 's1', queue_id: 'q1', text: 'same text' }, { submit_id: 'undated', text: 'undated' }, { submit_id: 'late', text: 'late', at: at(900) });
  await fs.writeFile(file, sent.slice(0, 400).map((x) => JSON.stringify(x)).join('\n') + '\n');
  let reads = 0;
  const state = { sentPath: () => file, readSent: async () => { reads++; return (await fs.readFile(file, 'utf8')).trim().split('\n').map(JSON.parse); } };
  const hub = { state }, thread = { id: 'synthetic', sent: sent.slice(400), sessions: [] };
  const slow = slowMergeDurableSentItems;
  const referenceHub = { state: { readSent: async () => sent.slice(0, 400) } };
  assert.deepEqual(await mergeDurableSentItems(hub, thread, rows), await slow(referenceHub, thread, rows));
  const stats = { receiptCandidates: 0, placementSteps: 0 };
  const appended = [...rows, { type: 'assistant', text: 'tail', at: at(12) }];
  assert.deepEqual(await mergeDurableSentItems(hub, thread, appended, stats), await slow(referenceHub, thread, appended));
  assert.equal(reads, 1);
  assert.equal(stats.receiptCandidates, 300);
  assert.ok(stats.placementSteps < 5000, JSON.stringify(stats));
  t.diagnostic(`warm spill reads=${reads}; receipt candidates=${stats.receiptCandidates}; placement steps=${stats.placementSteps}; originals=${appended.length}; durable=${sent.length}`);
  await fs.appendFile(file, JSON.stringify({ submit_id: 'new', text: 'new', at: at(10) }) + '\n');
  await mergeDurableSentItems(hub, thread, rows);
  assert.equal(reads, 2);
});

test('unproved spill failures are retried', async () => {
  const dir = await makeTemp('chat-sent-failure');
  const file = path.join(dir, 'spill'); await fs.writeFile(file, 'x');
  let calls = 0;
  const hub = { state: { sentPath: () => file, readSent: async () => { if (++calls === 1) throw Error('temporary'); return [{ submit_id: 'one', text: 'hello', at: '2025-01-01T00:00:00Z' }]; } } };
  const thread = { id: 'failure', sent: [] };
  assert.deepEqual(await mergeDurableSentItems(hub, thread, []), []);
  assert.equal((await mergeDurableSentItems(hub, thread, [])).length, 1);
  assert.equal(calls, 2);
});

test('structured receipts cannot restore input hidden by recorded publication or private flag', async () => {
  const { mergeDurableSentItems } = require('../app/chat-sent.js');
  const { FOLLOW_MARKER, followHash } = require('../../connectors/hub-common.js');
  const trailer = FOLLOW_MARKER + 'ref: hidden';
  const base = { submit_id: 'x', to: 'lead', source: 'user', text: 'body' + trailer, raw_text: 'body', attachments: [{ file: 'f', name: 'f' }] };
  for (const show of ['private', 'replies']) {
    const thread = { id: 't', sent: [base], sessions: [{ name: 'lead' }], follow_publication: { [followHash(trailer)]: show } };
    assert.deepEqual(await mergeDurableSentItems({}, thread, []), []);
  }
  assert.deepEqual(await mergeDurableSentItems({}, { id: 't', sent: [{ ...base, private: true }], sessions: [] }, []), []);
});

test('native Codex receipts merge once per input, including identical steering on the same turn', async () => {
  const session = { name: 'lead', session_instance: 'instance', transport: 'native', cli: 'codex' };
  const entries = ['a', 'b'].map(submit_id => ({
    submit_id, to: 'lead', text: 'again', raw_text: 'again', source: 'user',
    receipt_binding: { session_instance: 'instance', native_turn_id: 'turn' },
  }));
  const rows = [1, 2].map(offset => ({
    type: 'human', session: 'lead', text: 'again',
    _transcript_record: { provider: 'gpt', turn_id: 'turn', offset },
  }));
  const merge = (items, overrides = {}) => mergeDurableSentItems({}, {
    sessions: [{ ...session, ...overrides }],
  }, items, undefined, entries);
  assert.deepEqual((await merge(rows)).map(row => row.submit_id), ['a', 'b']);
  assert.equal((await merge(rows.slice(0, 1))).length, 2);
  assert.equal((await merge(rows, { session_instance: 'other' })).length, 4);
  assert.equal((await merge(rows, { transport: 'tmux' })).length, 4);
  for (const extra of [{ session: 'other' }, { text: 'different' }, { _transcript_record: { provider: 'gpt', turn_id: 'other' } }]) {
    assert.equal((await merge([{ ...rows[0], ...extra }])).length, 3);
  }
});

test('Claude input sent mid-turn shows once, paired by the id its receipt records', async () => {
  const thread = { sessions: [{ name: 'lead', session_instance: 'instance', transport: 'native', cli: 'claude', cli_session_id: 'conversation' }] };
  const steer = (n) => ({ type: 'attachment', uuid: `row-${n}`, entrypoint: 'sdk-cli', sessionId: 'conversation', isSidechain: false, timestamp: `2026-12-25T03:17:2${n}.000Z`,
    attachment: { type: 'queued_command', commandMode: 'prompt', hostsOwnTurn: true, source_uuid: `input-${n}`, delivery_id: `delivery-${n}`, prompt: 'again' } });
  const raw = [
    { type: 'user', uuid: 'start', origin: { kind: 'human' }, sessionId: 'conversation', timestamp: '2026-12-25T03:17:20.000Z', message: { role: 'user', content: 'Go' } },
    steer(1), steer(2),
  ].map(row => JSON.stringify(row)).join('\n') + '\n';
  const items = require('../../connectors/claude/hub').parseChat(raw, thread, 'lead').map(item => ({ ...item, session: 'lead' }));
  const entries = [1, 2].map(n => ({
    submit_id: `submit-${n}`, queue_id: `queue-${n}`, to: 'lead', text: 'again', source: 'user', at: `2026-12-25T03:17:2${n + 4}.000Z`,
    transcript_record: { uuid: `input-${n}`, conversation_id: 'conversation' },
    receipt_binding: { session_instance: 'instance', cli_session_id: 'conversation' },
  }));
  const shown = await mergeDurableSentItems({}, thread, items, undefined, entries);
  assert.deepEqual(shown.map(row => [row.text, row.queue_id]), [['Go', undefined], ['again', 'queue-1'], ['again', 'queue-2']]);
});

test('long native turn keeps repeated steering in receipt order', async () => {
  const sessions = [{ name: 'lead', session_instance: 'instance', transport: 'native', cli: 'codex' }];
  const entries = Array.from({ length: 10000 }, (_, index) => ({
    submit_id: String(index), to: 'lead', text: 'repeat', raw_text: 'repeat',
    receipt_binding: { session_instance: 'instance', native_turn_id: 'turn' },
  }));
  const rows = entries.map((_, offset) => ({
    type: 'human', session: 'lead', text: 'repeat', _transcript_record: { provider: 'gpt', turn_id: 'turn', offset },
  }));
  const result = await mergeDurableSentItems({}, { sessions }, rows, undefined, entries);
  assert.deepEqual(result.map(item => item.submit_id), entries.map(entry => entry.submit_id));
});

for (const [cli, provider] of [['pi', 'pi'], ['kimi', 'kimi'], ['agy', 'gemini']]) {
  test(cli + ' displays each native user input once and preserves unbound transcript rows', async () => {
    const session = { name: 'lead', session_instance: 'instance', transport: 'native', cli };
    const entries = ['a', 'b'].map(submit_id => ({
      submit_id, to: 'lead', text: 'again', raw_text: 'again', source: 'user',
      receipt_binding: { session_instance: 'instance' },
    }));
    const rows = [1, 2].map(offset => ({
      type: 'human', session: 'lead', text: 'again',
      _transcript_record: { provider, offset, turn_id: String(offset) },
    }));
    const merge = (items, sent = entries) => mergeDurableSentItems({}, { sessions: [session] }, items, undefined, sent);
    assert.deepEqual((await merge(rows)).map(row => row.submit_id), ['a', 'b']);
    assert.equal((await merge(rows.slice(0, 1))).length, 2);
    assert.equal((await merge(rows, entries.slice(0, 1))).length, 2);
    for (const extra of [{ by: 'assistant' }, { session: 'elsewhere' }, { card: true }, { _transcript_record: { provider: 'gpt' } }]) {
      assert.equal((await merge([{ ...rows[0], ...extra }])).length, 3);
    }
    for (const extra of [{ receipt_binding: null }, { receipt_binding: { session_instance: 'old' } }, { source: 'result' }]) {
      assert.equal((await merge(rows, [{ ...entries[0], ...extra }])).length, 3);
    }
  });
}

test('a native transcript echo waits for the bound queue receipt without hiding another hello', async () => {
  const session = { name: 'lead', session_instance: 'instance', transport: 'native', cli: 'agy', live: true };
  const thread = { sessions: [session] };
  const { appendTrailer } = require('../app/follow-through-publication');
  const text = appendTrailer(thread, 'hello', { ref: 'second', show: 'chat', compact: true,
    body: 'id: wcft-' + 'a'.repeat(32) + '\nproof: wcft-' + 'b'.repeat(32) + '\npolicy text' });
  const entry = { id: 'q', source: 'user', submit_id: 'second', text: 'hello', _lead_input: {
    text, state: 'possible_dispatch', session: 'lead', session_instance: 'instance', entry_id: 'q', id: 'second',
  } };
  session.queue = [entry];
  const rows = require('../../connectors/agy/hub').parseChat(['hello', text].map(content =>
    JSON.stringify({ type: 'USER_INPUT', content })).join('\n') + '\n', thread, 'lead').map(row => ({ ...row, session: 'lead' }));
  assert.equal(rows.length, 2);
  const merge = (sent = []) => mergeDurableSentItems({}, thread, rows, undefined, sent);
  const pending = await merge();
  assert.deepEqual(pending.map(row => row.text), ['hello']);
  assert.equal(pending[0].queue_id, undefined);
  assert.equal(session.queue[0], entry);
  entry._lead_input.session_instance = 'old';
  assert.equal((await merge()).length, 2);
  entry._lead_input.session_instance = 'instance';
  session.queue = [];
  const confirmed = await merge([{ text, source: 'user', to: 'lead', submit_id: 'second', queue_id: 'q',
    receipt_binding: { session_instance: 'instance' } }]);
  assert.deepEqual(confirmed.map(row => row.text), ['hello', 'hello']);
  assert.deepEqual(confirmed.map(row => row.queue_id), [undefined, 'q']);
  assert.doesNotMatch(JSON.stringify(confirmed), /publicationHash|wcft-|_transcript_record/);
});

test('Antigravity reconciles card echoes by press identity, including older inputs without receipts', async () => {
  const session = { name: 'lead', session_instance: 'instance', transport: 'native', cli: 'agy' };
  const thread = { sessions: [session] };
  const { appendTrailer } = require('../app/follow-through-publication');
  const choice = '[card first] picked: Confirm';
  const tracked = appendTrailer(thread, choice, { ref: 'press', show: 'chat', compact: true,
    body: 'id: wcft-' + 'a'.repeat(32) + '\nproof: wcft-' + 'b'.repeat(32) });
  const legacy = '[card second] picked: Confirm';
  const unmatched = '[card third] picked: Confirm';
  const rows = require('../../connectors/agy/hub').parseChat([tracked, unmatched, legacy].map(content =>
    JSON.stringify({ type: 'USER_INPUT', content })).join('\n'), thread, 'lead').map(row => ({ ...row, session: 'lead' }));
  const entries = [tracked, legacy].map((text, i) => ({
    text, source: 'card', to: 'lead', submit_id: 'press-' + i, receipt_binding: { session_instance: 'instance' },
  }));

  const result = await mergeDurableSentItems({}, thread, rows, undefined, entries);
  assert.deepEqual(result.map(row => [row.text, row.submit_id]), [
    ['Picked Confirm', 'press-0'], ['Picked Confirm', undefined], ['Picked Confirm', 'press-1'],
  ]);
  assert.doesNotMatch(JSON.stringify(result), /cardHash|publicationHash|wcft-|_transcript_record/);
});
