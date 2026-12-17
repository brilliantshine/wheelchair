'use strict';
const { textOf, unwrap, stripStyleTrailer, transcriptRowRecords, transcriptRows, itemAt, resetAt, currentAt, toolDetail, resultText, foldResults, snapshotTurn, makeTool, consultationTool, memoryTool } = require('../hub-common');

function isCodexHuman(row, codexTurn, text) {
  const payload = row.payload || row;
  const role = payload.type === 'message' ? payload.role : row.message?.role;
  if (row.type !== 'response_item' || role !== 'user' || !codexTurn) return false;
  return true;
}

function identifiers(value) {
  const text = Array.isArray(value) ? resultText(value) : (typeof value === 'string' ? value : JSON.stringify(value ?? ''));
  const ids = [];
  for (const match of text.matchAll(/(?:cell[_ ]id|session[_ ]id|cell ID)[\s\"':=]+([\w-]+)/gi)) ids.push(match[1]);
  return ids;
}
function codexReply(turns, row, calls, privateIds, internalIds, memoryIds) {
  const payload = row.payload || row;
  if (['function_call_output', 'custom_tool_call_output'].includes(payload.type)) {
    const call = calls.get(payload.call_id);
    foldResults(calls, [[payload.call_id, payload.output]]);
    if (call?.item.text === 'Project lead consultation') for (const id of identifiers(payload.output)) privateIds.add(id);
    if (call?.item.text === 'Project memory') for (const id of identifiers(payload.output)) memoryIds.add(id);
    if (call?.item.internal) for (const id of identifiers(payload.output)) internalIds.add(id);
    return;
  }
  if (!turns.length) return;
  const content = payload.type === 'message' ? payload.content : row.message?.content;
  const role = payload.type === 'message' ? payload.role : row.message?.role;
  if (row.type === 'response_item' && role === 'assistant') {
    const text = unwrap(textOf(content));
    if (text) turns.at(-1).replies.push({ type: 'assistant', text, at: itemAt(row) });
  } else if (['custom_tool_call', 'function_call'].includes(payload.type)) {
    const input = payload.arguments ?? payload.input;
    const tool = makeTool(payload.name || payload.function?.name, input, itemAt(row));
    if (identifiers(input).some(id => privateIds.has(id))) consultationTool(tool);
    if (identifiers(input).some(id => memoryIds.has(id))) memoryTool(tool);
    // A poll of a yielded private call returns its output under the poll's own input.
    if (identifiers(input).some(id => internalIds.has(id))) tool.internal = true;
    turns.at(-1).replies.push(tool);
    if (payload.call_id) calls.set(payload.call_id, { item: tool, input, turnIndex: turns.length - 1 });
  }
}

function normalizeCodexCoordText(text) {
  return String(text || '').replace(/\r\n/g, '\n').trim();
}

function finalizeCodexTurnCoord(turn) {
  if (!turn || !turn.coord || !Array.isArray(turn.intervalEvents)) return;
  const fullNorm = normalizeCodexCoordText(turn.human);
  const strippedNorm = normalizeCodexCoordText(stripStyleTrailer(turn.human));
  const matchesTurnText = (evText) => {
    const norm = normalizeCodexCoordText(evText);
    if (!norm) return false;
    return norm === fullNorm || normalizeCodexCoordText(stripStyleTrailer(evText)) === strippedNorm;
  };
  const byKind = new Map();
  for (const ev of turn.intervalEvents) {
    if (turn.coord.turn_id && ev.turnId && ev.turnId !== turn.coord.turn_id) continue;
    if (!matchesTurnText(ev.text)) continue;
    if (!byKind.has(ev.kind)) byKind.set(ev.kind, []);
    byKind.get(ev.kind).push(ev.offset);
  }
  const offsets = new Set([turn.coord.offset]);
  for (const kindOffsets of byKind.values()) {
    if (kindOffsets.length === 1) offsets.add(kindOffsets[0]);
  }
  turn.coord.offsets = [...offsets];
  delete turn.intervalEvents;
}

function createChatState() {
  return { turns: [], calls: new Map(), privateIds: new Set(), internalIds: new Set(), memoryIds: new Set(), codexTurn: false,
    codexHumanSeen: false, currentTurnId: null, humanOrdinal: 0, activeHumanTurn: null,
    pendingIntervalEvents: [], wrapperCandidates: [], at: null, rendered: [], nextId: 0 };
}

function appendChat(state, raw, offset, thread, sessionName) {
  resetAt(state.at);
  const dirty = new Set();
  for (const rec of transcriptRowRecords(raw, offset)) {
    const row = rec.row;
    const activeIndex = state.activeHumanTurn ? state.turns.length - 1 : -1;
    const payload = row.payload || row;
    const content = payload.type === 'message' ? payload.content : row.message?.content;
    const text = unwrap(textOf(content));
    if (row.type === 'event_msg' && payload.type === 'task_started') {
      if (activeIndex >= 0) dirty.add(activeIndex);
      finalizeCodexTurnCoord(state.activeHumanTurn);
      state.activeHumanTurn = null;
      state.pendingIntervalEvents = [];
      state.wrapperCandidates = [];
      state.currentTurnId = typeof payload.turn_id === 'string' && payload.turn_id ? payload.turn_id : null;
      state.codexTurn = false;
      state.codexHumanSeen = false;
      continue;
    }
    if (row.type === 'turn_context' || payload.type === 'turn_context') {
      if (state.activeHumanTurn) {
        if (activeIndex >= 0) dirty.add(activeIndex);
        finalizeCodexTurnCoord(state.activeHumanTurn);
        state.activeHumanTurn = null;
        state.pendingIntervalEvents = [];
      }
      if (typeof payload.turn_id === 'string' && payload.turn_id) state.currentTurnId = payload.turn_id;
      state.wrapperCandidates = [];
      state.codexTurn = true;
      state.codexHumanSeen = false;
      continue;
    }
    if (row.type === 'event_msg' && payload.type === 'user_message' && typeof payload.message === 'string') {
      if (state.currentTurnId || state.codexTurn) {
        const ev = { kind: 'user_message', offset: rec.offset, text: unwrap(payload.message), turnId: state.currentTurnId };
        if (state.activeHumanTurn) { state.activeHumanTurn.intervalEvents.push(ev); dirty.add(activeIndex); }
        else state.pendingIntervalEvents.push(ev);
      }
      continue;
    }
    if (row.type === 'event_msg' && payload.type === 'item_completed' && payload.item?.type === 'UserMessage' && Array.isArray(payload.item.content)) {
      const itemTurn = typeof payload.turn_id === 'string' && payload.turn_id ? payload.turn_id : null;
      const turnMatches = itemTurn ? itemTurn === state.currentTurnId : state.codexTurn;
      if (turnMatches) {
        const ev = { kind: 'item_completed', offset: rec.offset, text: unwrap(textOf(payload.item.content)), turnId: itemTurn || state.currentTurnId };
        if (state.activeHumanTurn) { state.activeHumanTurn.intervalEvents.push(ev); dirty.add(activeIndex); }
        else state.pendingIntervalEvents.push(ev);
      }
      continue;
    }
    if (row.type === 'event_msg' && (payload.type === 'task_complete' || payload.type === 'turn_aborted')) {
      const tid = (typeof payload.turn_id === 'string' && payload.turn_id) || state.currentTurnId;
      if (tid === state.currentTurnId || !payload.turn_id) {
        if (activeIndex >= 0) dirty.add(activeIndex);
        finalizeCodexTurnCoord(state.activeHumanTurn);
        state.activeHumanTurn = null;
        state.pendingIntervalEvents = [];
        state.wrapperCandidates = [];
        state.currentTurnId = null;
        state.codexTurn = false;
        state.codexHumanSeen = false;
      }
      continue;
    }
    const user = row.type === 'response_item' && (payload.type === 'message' ? payload.role : row.message?.role) === 'user';
    if (user && state.codexHumanSeen) { state.codexTurn = false; state.codexHumanSeen = false; }
    if (isCodexHuman(row, state.codexTurn, text)) {
      const wrapper = text.startsWith('# AGENTS.md') || text.startsWith('<environment_context>');
      if (state.activeHumanTurn) {
        dirty.add(activeIndex);
        finalizeCodexTurnCoord(state.activeHumanTurn);
      }
      const turn = {
        human: text,
        replies: [],
        at: itemAt(row),
        coord: {
          provider: 'gpt',
          offset: rec.offset,
          end: rec.end,
          ...(!wrapper ? { ordinal: state.humanOrdinal++ } : {}),
          ...(state.currentTurnId ? { turn_id: state.currentTurnId } : {}),
        },
        intervalEvents: [...state.pendingIntervalEvents],
        wrapper,
      };
      if (!wrapper) state.pendingIntervalEvents = [];
      state.activeHumanTurn = turn;
      state.turns.push(turn);
      if (wrapper) {
        for (const previous of state.wrapperCandidates) {
          if (normalizeCodexCoordText(previous.turn.human) === normalizeCodexCoordText(text)) {
            previous.turn.ambiguousWrapper = true;
            turn.ambiguousWrapper = true;
            dirty.add(previous.index);
          }
        }
        state.wrapperCandidates.push({ turn, index: state.turns.length - 1 });
      }
      state.codexHumanSeen = !wrapper;
    } else {
      if (['function_call_output', 'custom_tool_call_output'].includes(payload.type)) {
        const call = state.calls.get(payload.call_id);
        if (Number.isInteger(call?.turnIndex)) dirty.add(call.turnIndex);
      }
      const index = state.turns.length - 1;
      const turn = state.turns[index];
      const before = turn?.replies.length || 0;
      codexReply(state.turns, row, state.calls, state.privateIds, state.internalIds, state.memoryIds);
      if (turn && turn.replies.length !== before) {
        dirty.add(index);
        for (const reply of turn.replies.slice(before)) {
          if (sessionName && reply.type === 'assistant') reply.id = `${sessionName}#${state.nextId++}`;
        }
      }
    }
  }
  state.at = currentAt();
  for (let i = state.rendered.length; i < state.turns.length; i++) dirty.add(i);
  for (const i of dirty) {
    const turn = state.turns[i];
    // Finalization consumes receipt events; retain them on the active turn for later tails.
    const view = turn === state.activeHumanTurn
      ? { ...turn, coord: { ...turn.coord }, intervalEvents: [...turn.intervalEvents] }
      : turn;
    finalizeCodexTurnCoord(view);
    // Equal wrapper-shaped response rows make event-text correlation ambiguous.
    // Their own response offsets remain independently usable.
    if (view.ambiguousWrapper) view.coord = { ...view.coord, offsets: [view.coord.offset] };
    state.rendered[i] = view.wrapper && !thread?.literalStructuredTurn?.(view) ? [] : snapshotTurn(view, thread);
  }
  return state.rendered.flat();
}

function parseCodex(raw, thread, sessionName) {
  return appendChat(createChatState(), raw, 0, thread, sessionName);
}

function readReport(raw, payload = {}) { let last = ''; for (const row of transcriptRows(raw)) { const text = unwrap(textOf((() => { const payload = row.payload || row; return row.type === 'response_item' && payload.type === 'message' && payload.role === 'assistant' ? payload.content : null; })())); if (text) last = text; } return { text: last, settled: true }; }
module.exports = { nativeEcho: 'turn', parseChat: parseCodex, createChatState, appendChat, readReport, managedTurnRecovery: true };
