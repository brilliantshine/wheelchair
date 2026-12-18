'use strict';
const { textOf, unwrap, transcriptRowRecords, transcriptRows, itemAt, resetAt, toolDetail, resultText, foldResults, snapshotTurn, makeTool } = require('../hub-common');

function kimiReport(raw, turnId) {
  const turns = [];
  let turn;
  for (const row of transcriptRows(raw)) {
    if (row.type === 'turn.prompt' && row.origin?.kind === 'user') {
      turn = { id: row.turnId, steps: new Map() };
      turns.push(turn);
    } else if (row.type === 'turn.ended' && row.turnId === turn?.id && (row.agentId === undefined || row.agentId === 'main')) {
      turn = null;
    } else if (turn && row.type === 'context.append_loop_event') {
      const event = row.event || {};
      if (event.type === 'step.begin' && !turn.steps.has(event.uuid)) turn.steps.set(event.uuid, []);
      if (event.type === 'content.part' && event.part?.type === 'text' && turn.steps.has(event.stepUuid)) {
        turn.steps.get(event.stepUuid).push({ block: event.block, text: event.part.text || '' });
      }
    }
  }
  const selected = turnId == null ? turns.at(-1) : turns.find((item) => item.id === turnId);
  const parts = selected && [...selected.steps.values()].filter((step) => step.length).at(-1);
  return parts ? parts.sort((a, b) => a.block - b.block).map((part) => part.text).join('') : '';
}

function kimiCoord(rec, row, ordinal) {
  const turnId = Number.isInteger(row.turnId) ? row.turnId : (row.turnId != null && row.turnId !== '' ? row.turnId : ordinal);
  return {
    provider: 'kimi',
    offset: rec.offset,
    end: rec.end,
    ordinal,
    turn_id: String(turnId),
  };
}

function createChatState() {
  return { turns: [], calls: new Map(), steps: new Map(), recognised: false, ordinal: 0, rendered: [], nextId: 0 };
}

function appendChat(state, raw, offset, thread, sessionName) {
  const dirty = new Set();
  const at = (row) => Number.isFinite(row.time) ? new Date(row.time).toISOString() : new Date(0).toISOString();
  for (const rec of transcriptRowRecords(raw, offset)) {
    const row = rec.row;
    if (row.type === 'turn.prompt' && row.origin?.kind === 'user') {
      state.recognised = true;
      const isMain = row.agentId === undefined || row.agentId === 'main';
      const coord = isMain ? kimiCoord(rec, row, state.ordinal++) : null;
      state.turns.push({ human: unwrap(textOf(row.input)), replies: [], at: at(row), ...(coord ? { coord } : {}) });
    } else if (row.type === 'context.append_loop_event') {
      const event = row.event || {};
      if (!['content.part', 'tool.call', 'tool.result'].includes(event.type)) continue;
      if (event.type !== 'content.part' || event.part?.type === 'text') state.recognised = true;
      if (!state.turns.length) continue;
      const index = state.turns.length - 1;
      if (event.type === 'content.part' && event.part?.type === 'text') {
        let step = state.steps.get(event.stepUuid);
        if (!step) {
          const reply = { type: 'assistant', text: '', at: at(row), ...(sessionName ? { id: `${sessionName}#${state.nextId++}` } : {}) };
          step = { reply, turnIndex: index };
          state.steps.set(event.stepUuid, step);
          state.turns[index].replies.push(reply);
        }
        step.reply.text += event.part.text || '';
        dirty.add(step.turnIndex);
      } else if (event.type === 'tool.call') {
        const tool = makeTool(event.name, event.args, at(row));
        state.turns[index].replies.push(tool);
        if (event.toolCallId) state.calls.set(event.toolCallId, { item: tool, input: event.args, turnIndex: index });
        dirty.add(index);
      } else if (event.type === 'tool.result') {
        const call = state.calls.get(event.toolCallId);
        foldResults(state.calls, [[event.toolCallId, event.result?.output]]);
        if (call) dirty.add(call.turnIndex);
      }
    }
  }
  for (let i = state.rendered.length; i < state.turns.length; i++) dirty.add(i);
  for (const i of dirty) state.rendered[i] = snapshotTurn(state.turns[i], thread);
  if (!state.recognised) return [{ type: 'notice', text: "Couldn't read this Kimi Code transcript", at: new Date(0).toISOString() }];
  return state.rendered.flat();
}

function parseKimi(raw, thread, sessionName) { return appendChat(createChatState(), raw, 0, thread, sessionName); }


function readReport(raw, payload = {}) { return { text: kimiReport(raw, payload.turn_id), settled: true }; }
module.exports = { nativeEcho: 'stream', parseChat: parseKimi, createChatState, appendChat, readReport };
