'use strict';
const { textOf, unwrap, transcriptRows, transcriptRowRecords, itemAt, resetAt, currentAt, toolDetail, resultText, foldResults, snapshotTurn, makeTool } = require('../hub-common');

function hasPiEntry(raw, entryId) {
  return transcriptRows(raw).some((row) => row.id === entryId && row.type === 'message' && row.message?.role === 'assistant');
}

function piReport(raw, entryId) {
  if (entryId == null) return '';
  const row = transcriptRows(raw).find((item) => item.id === entryId && item.type === 'message' && item.message?.role === 'assistant');
  return row ? textOf(row.message.content) : '';
}

function createChatState() {
  return { turns: [], calls: new Map(), ordinal: 0, at: null, rendered: [], nextId: 0 };
}

function appendChat(state, raw, offset, thread, sessionName) {
  resetAt(state.at);
  const dirty = new Set();
  // The machine normally redacts its copy; also protect chat if it reads another copy.
  for (const rec of transcriptRowRecords(raw, offset)) {
    // Compute coordinates before redaction, which can change byte lengths.
    const row = JSON.parse(JSON.stringify(rec.row).replace(/sk-or-[A-Za-z0-9_-]+/g, '[redacted key]'));
    if (row.type !== 'message') continue;
    const message = row.message || {};
    if (message.role === 'user') {
      const coord = { provider: 'pi', offset: rec.offset, end: rec.end, ordinal: state.ordinal++,
        ...(typeof row.id === 'string' && row.id ? { uuid: row.id } : {}),
        ...(sessionName ? { conversation_id: sessionName } : {}) };
      state.turns.push({ human: unwrap(textOf(message.content)), replies: [], at: itemAt(row), coord });
    }
    else if (message.role === 'toolResult') {
      const call = state.calls.get(message.toolCallId);
      foldResults(state.calls, [[message.toolCallId, message.content]]);
      if (call) dirty.add(call.turnIndex);
    } else if (message.role === 'assistant' && state.turns.length) {
      const index = state.turns.length - 1, turn = state.turns[index];
      const text = unwrap(textOf(message.content));
      if (text) turn.replies.push({ type: 'assistant', text, at: itemAt(row), ...(sessionName ? { id: `${sessionName}#${state.nextId++}` } : {}) });
      for (const call of Array.isArray(message.content) ? message.content.filter((part) => part.type === 'toolCall') : []) {
        const tool = makeTool(call.name, call.arguments, itemAt(row));
        turn.replies.push(tool);
        if (call.id) state.calls.set(call.id, { item: tool, input: call.arguments, turnIndex: index });
      }
      dirty.add(index);
    }
  }
  state.at = currentAt();
  for (let i = state.rendered.length; i < state.turns.length; i++) dirty.add(i);
  for (const i of dirty) state.rendered[i] = snapshotTurn(state.turns[i], thread);
  return state.rendered.flat();
}

function parsePi(raw, thread, sessionName) { return appendChat(createChatState(), raw, 0, thread, sessionName); }


function readReport(raw, payload = {}) { return { text: piReport(raw, payload.entry_id), settled: !payload.entry_id || hasPiEntry(raw, payload.entry_id) }; }
module.exports = { parseChat: parsePi, createChatState, appendChat, readReport };
