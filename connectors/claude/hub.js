'use strict';
const { textOf, unwrap, transcriptRowRecords, transcriptRows, itemAt, resetAt, currentAt, toolDetail, resultText, foldResults, snapshotTurn, makeTool } = require('../hub-common');

// Claude replaces long text written before a tool call with a one-block summary, saved as a thinking
// block. staysIfReplyIsCut marks that summary; the model's own reasoning never carries it.
function condensedReply(row) {
  if (row.staysIfReplyIsCut !== true || !Array.isArray(row.message?.content)) return '';
  return row.message.content.filter((p) => p.type === 'thinking' && typeof p.thinking === 'string').map((p) => p.thinking).join('').trim();
}

function claudeReply(turns, row, calls) {
  if (row.type === 'user' && Array.isArray(row.message?.content) && foldResults(calls, row.message.content.filter((p) => p.type === 'tool_result').map((p) => [p.tool_use_id, p.content]))) return;
  if (!turns.length || row.type !== 'assistant' || row.message?.role !== 'assistant') return;
  const content = row.message.content;
  const text = unwrap(textOf(content));
  if (text) turns.at(-1).replies.push({ type: 'assistant', text, at: itemAt(row) });
  const condensed = condensedReply(row);
  if (condensed) turns.at(-1).replies.push({ type: 'assistant', text: condensed, condensed: true, at: itemAt(row) });
  for (const item of Array.isArray(content) ? content.filter((p) => p.type === 'tool_use') : []) {
    const tool = makeTool(item.name, item.input, itemAt(row));
    turns.at(-1).replies.push(tool);
    if (item.id) calls.set(item.id, { item: tool, input: item.input, turnIndex: turns.length - 1 });
  }
}

function isClaudeMidTurnHuman(row) {
  const item = row.type === 'attachment' ? row.attachment : null;
  return Boolean(item && item.type === 'queued_command' && item.commandMode === 'prompt' && item.origin?.kind === 'human');
}

function claudeCoord(rec, row, ordinal, inputUuid) {
  const uuid = inputUuid || (typeof row.uuid === 'string' && row.uuid) || (typeof row.attachment?.uuid === 'string' && row.attachment.uuid) || null;
  const conversationId = (typeof row.sessionId === 'string' && row.sessionId) || null;
  return {
    provider: 'claude',
    offset: rec.offset,
    end: rec.end,
    ordinal,
    ...(uuid ? { uuid } : {}),
    ...(conversationId ? { conversation_id: conversationId } : {}),
  };
}

function createChatState() {
  return { turns: [], calls: new Map(), ordinal: 0, at: null, rendered: [], nextId: 0 };
}

function appendChat(state, raw, offset, thread, sessionName) {
  resetAt(state.at);
  const dirty = new Set();
  // Claude Code's stream-json inputs omit the TUI's origin marker.
  // Restrict this shape to the native launch's own conversation. Tool
  // results and notices from the harness must never start a human turn.
  const native = sessionName && thread?.sessions?.find(s =>
    s.name === sessionName && s.cli === 'claude' && s.transport === 'native');
  const streamInput = row => native?.cli_session_id && row.sessionId === native.cli_session_id
    && row.entrypoint === 'sdk-cli' && row.turnOrigin === 'sdk' && row.rowSource === 'local'
    && row.promptSource === 'sdk' && row.message?.role === 'user' && typeof row.message.content === 'string'
    && !row.origin && !row.isSidechain && !row.isMeta && !row.isSynthetic && !!row.uuid;
  const steeredInput = row => native?.cli_session_id && row.sessionId === native.cli_session_id
    && row.entrypoint === 'sdk-cli' && !row.isSidechain && row.type === 'attachment'
    && row.attachment?.type === 'queued_command' && row.attachment.commandMode === 'prompt'
    && !row.attachment.origin && row.attachment.hostsOwnTurn === true
    && typeof row.attachment.delivery_id === 'string' && typeof row.attachment.prompt === 'string';
  for (const rec of transcriptRowRecords(raw, offset)) {
    const row = rec.row;
    if (row.type === 'user' && (row.origin?.kind === 'human' || streamInput(row))) {
      state.turns.push({ human: unwrap(textOf(row.message?.content)), replies: [], at: itemAt(row), coord: claudeCoord(rec, row, state.ordinal++) });
    } else if (steeredInput(row)) {
      // The row has its own uuid. source_uuid is the input's id, the one its delivery receipt records.
      state.turns.push({ human: unwrap(textOf(row.attachment.prompt)), replies: [], at: itemAt(row), coord: claudeCoord(rec, row, state.ordinal++, row.attachment.source_uuid), after: state.turns.at(-1), steered: true });
    } else if (isClaudeMidTurnHuman(row)) {
      state.turns.push({ human: unwrap(textOf(row.attachment.prompt)), replies: [], at: itemAt(row), coord: claudeCoord(rec, row, state.ordinal++), after: state.turns.at(-1) });
    } else {
      for (const part of Array.isArray(row.message?.content) ? row.message.content : []) {
        if (part?.type === 'tool_result') {
          const call = state.calls.get(part.tool_use_id);
          if (call && Number.isInteger(call.turnIndex)) dirty.add(call.turnIndex);
        }
      }
      const index = state.turns.length - 1;
      const turn = state.turns[index];
      const before = turn?.replies.length || 0;
      claudeReply(state.turns, row, state.calls);
      if (turn && turn.replies.length !== before) {
        dirty.add(index);
        for (const reply of turn.replies.slice(before)) {
          // Numbering skips condensed replies, so ids saved before they were shown still name the same message.
          if (sessionName && reply.type === 'assistant') reply.id = reply.condensed ? `${sessionName}#${row.uuid || rec.offset}` : `${sessionName}#${state.nextId++}`;
        }
      }
    }
  }
  state.at = currentAt();
  for (let i = state.rendered.length; i < state.turns.length; i++) dirty.add(i);
  for (const i of dirty) state.rendered[i] = snapshotTurn(state.turns[i], thread);
  return state.rendered.flat();
}

function parseClaude(raw, thread, sessionName) {
  return appendChat(createChatState(), raw, 0, thread, sessionName);
}

function readReport(raw, payload = {}) { let last = ''; for (const row of transcriptRows(raw)) { const text = unwrap(textOf(row.type === 'assistant' && row.message?.role === 'assistant' ? row.message.content : null)); if (text) last = text; } return { text: last, settled: true }; }
module.exports = { parseChat: parseClaude, createChatState, appendChat, readReport };
