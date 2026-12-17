'use strict';
const { userInputText } = require('./input');
const { textOf, unwrap, transcriptRowRecords, transcriptRows, itemAt, resetAt, currentAt, toolDetail, resultText, foldResults, snapshotTurn, makeTool } = require('../hub-common');

function agyCoord(rec, row, ordinal) {
  const uuid = (typeof row.uuid === 'string' && row.uuid) || (typeof row.id === 'string' && row.id) || null;
  const conversationId = (typeof row.conversationId === 'string' && row.conversationId) || (typeof row.conversation_id === 'string' && row.conversation_id) || null;
  const turnId = row.turnId != null ? String(row.turnId) : (row.turn_id != null ? String(row.turn_id) : null);
  return {
    provider: 'gemini',
    offset: rec.offset,
    end: rec.end,
    ordinal,
    ...(uuid ? { uuid } : {}),
    ...(turnId != null ? { turn_id: turnId } : {}),
    ...(conversationId ? { conversation_id: conversationId } : {}),
  };
}

function createChatState() {
  return { turns: [], calls: [], recognised: false, nonempty: false, ordinal: 0, at: null, rendered: [], nextId: 0 };
}

function appendChat(state, raw, offset, thread, sessionName) {
  resetAt(state.at);
  state.nonempty ||= !!raw.trim();
  const dirty = new Set();
  for (const rec of transcriptRowRecords(raw, offset)) {
    const row = rec.row;
    if (!row || !['USER_INPUT', 'PLANNER_RESPONSE', 'GENERIC'].includes(row.type)) continue;
    state.recognised = true;
    if (row.type === 'USER_INPUT') {
      const content = typeof row.content === 'string' ? row.content : '';
      const request = userInputText(content);
      state.turns.push({ human: unwrap((request ?? content).trim()), silentCompact: request !== content && request?.trim() === '/compact', replies: [], at: itemAt(row), coord: agyCoord(rec, row, state.ordinal++) });
    } else if (state.turns.length && row.type === 'PLANNER_RESPONSE') {
      const index = state.turns.length - 1, turn = state.turns[index];
      const text = typeof row.content === 'string' ? unwrap(row.content) : '';
      if (text) turn.replies.push({ type: 'assistant', text, at: itemAt(row), ...(sessionName ? { id: `${sessionName}#${state.nextId++}` } : {}) });
      for (const call of Array.isArray(row.tool_calls) ? row.tool_calls : []) {
        const tool = makeTool(call.name, call.args, itemAt(row));
        turn.replies.push(tool);
        state.calls.push({ item: tool, input: call.args, turnIndex: index });
      }
      dirty.add(index);
    } else if (state.turns.length && row.type === 'GENERIC') {
      const call = state.calls.shift();
      if (call) {
        foldResults(new Map([[0, call]]), [[0, resultText(row.content).replace(/^(?:(?:Created At|Completed At):[^\r\n]*(?:\r?\n|$))+/, '')]]);
        dirty.add(call.turnIndex);
      }
    }
  }
  state.at = currentAt();
  for (let i = state.rendered.length; i < state.turns.length; i++) dirty.add(i);
  for (const i of dirty) {
    const turn = state.turns[i];
    state.rendered[i] = turn.silentCompact && !turn.replies.length ? [] : snapshotTurn(turn, thread);
  }
  if (!state.recognised && state.nonempty) return [{ type: 'notice', text: "Couldn't read this Antigravity transcript", at: new Date(0).toISOString() }];
  return state.rendered.flat();
}

function parseAgy(raw, thread, sessionName) { return appendChat(createChatState(), raw, 0, thread, sessionName); }

function readReport(raw, payload = {}) { let last = ''; for (const row of transcriptRows(raw)) { const text = unwrap(textOf(row.type === 'PLANNER_RESPONSE' && typeof row.content === 'string' ? row.content : null)); if (text) last = text; } return { text: last, settled: true }; }
module.exports = { compactReceipt: true, nativeEcho: 'stream', parseChat: parseAgy, createChatState, appendChat, readReport };
