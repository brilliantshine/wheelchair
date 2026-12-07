'use strict';
const { textOf, unwrap, stripStyleTrailer, transcriptRowRecords, transcriptRows, itemAt, resetAt, toolDetail, resultText, foldResults, renderTurn, makeTool, consultationTool } = require('../hub-common');

function isCodexHuman(row, codexTurn, text) {
  const payload = row.payload || row;
  const role = payload.type === 'message' ? payload.role : row.message?.role;
  if (row.type !== 'response_item' || role !== 'user' || !codexTurn) return false;
  return !text.startsWith('# AGENTS.md') && !text.startsWith('<environment_context>');
}

function identifiers(value) {
  const text = Array.isArray(value) ? resultText(value) : (typeof value === 'string' ? value : JSON.stringify(value ?? ''));
  const ids = [];
  for (const match of text.matchAll(/(?:cell[_ ]id|session[_ ]id|cell ID)[\s\"':=]+([\w-]+)/gi)) ids.push(match[1]);
  return ids;
}
function codexReply(turns, row, calls, privateIds) {
  const payload = row.payload || row;
  if (['function_call_output', 'custom_tool_call_output'].includes(payload.type)) {
    const call = calls.get(payload.call_id);
    foldResults(calls, [[payload.call_id, payload.output]]);
    if (call?.item.text === 'Project lead consultation') for (const id of identifiers(payload.output)) privateIds.add(id);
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
    turns.at(-1).replies.push(tool);
    if (payload.call_id) calls.set(payload.call_id, { item: tool, input });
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

function parseCodex(raw, thread, sessionName) {
  resetAt();
  const turns = [], calls = new Map(), privateIds = new Set();
  let codexTurn = false, codexHumanSeen = false;
  let currentTurnId = null, humanOrdinal = 0;
  let activeHumanTurn = null, pendingIntervalEvents = [];
  for (const rec of transcriptRowRecords(raw)) {
    const row = rec.row;
    const payload = row.payload || row;
    const content = payload.type === 'message' ? payload.content : row.message?.content;
    const text = unwrap(textOf(content));
    if (row.type === 'event_msg' && payload.type === 'task_started') {
      finalizeCodexTurnCoord(activeHumanTurn);
      activeHumanTurn = null;
      pendingIntervalEvents = [];
      currentTurnId = typeof payload.turn_id === 'string' && payload.turn_id ? payload.turn_id : null;
      codexTurn = false;
      codexHumanSeen = false;
      continue;
    }
    if (row.type === 'turn_context' || payload.type === 'turn_context') {
      if (activeHumanTurn) {
        finalizeCodexTurnCoord(activeHumanTurn);
        activeHumanTurn = null;
        pendingIntervalEvents = [];
      }
      if (typeof payload.turn_id === 'string' && payload.turn_id) currentTurnId = payload.turn_id;
      codexTurn = true;
      codexHumanSeen = false;
      continue;
    }
    if (row.type === 'event_msg' && payload.type === 'user_message' && typeof payload.message === 'string') {
      if (currentTurnId || codexTurn) {
        const ev = { kind: 'user_message', offset: rec.offset, text: unwrap(payload.message), turnId: currentTurnId };
        if (activeHumanTurn) activeHumanTurn.intervalEvents.push(ev);
        else pendingIntervalEvents.push(ev);
      }
      continue;
    }
    if (row.type === 'event_msg' && payload.type === 'item_completed' && payload.item?.type === 'UserMessage' && Array.isArray(payload.item.content)) {
      const itemTurn = typeof payload.turn_id === 'string' && payload.turn_id ? payload.turn_id : null;
      const turnMatches = itemTurn ? itemTurn === currentTurnId : codexTurn;
      if (turnMatches) {
        const ev = { kind: 'item_completed', offset: rec.offset, text: unwrap(textOf(payload.item.content)), turnId: itemTurn || currentTurnId };
        if (activeHumanTurn) activeHumanTurn.intervalEvents.push(ev);
        else pendingIntervalEvents.push(ev);
      }
      continue;
    }
    if (row.type === 'event_msg' && (payload.type === 'task_complete' || payload.type === 'turn_aborted')) {
      const tid = (typeof payload.turn_id === 'string' && payload.turn_id) || currentTurnId;
      if (tid === currentTurnId || !payload.turn_id) {
        finalizeCodexTurnCoord(activeHumanTurn);
        activeHumanTurn = null;
        pendingIntervalEvents = [];
        currentTurnId = null;
        codexTurn = false;
        codexHumanSeen = false;
      }
      continue;
    }
    const user = row.type === 'response_item' && (payload.type === 'message' ? payload.role : row.message?.role) === 'user';
    if (user && codexHumanSeen) { codexTurn = false; codexHumanSeen = false; }
    if (isCodexHuman(row, codexTurn, text)) {
      const turn = {
        human: text,
        replies: [],
        at: itemAt(row),
        coord: {
          provider: 'gpt',
          offset: rec.offset,
          end: rec.end,
          ordinal: humanOrdinal++,
          ...(currentTurnId ? { turn_id: currentTurnId } : {}),
        },
        intervalEvents: pendingIntervalEvents,
      };
      pendingIntervalEvents = [];
      activeHumanTurn = turn;
      turns.push(turn);
      codexHumanSeen = true;
    } else codexReply(turns, row, calls, privateIds);
  }
  finalizeCodexTurnCoord(activeHumanTurn);
  if (sessionName) { let n = 0; for (const turn of turns) for (const reply of turn.replies) if (reply.type === 'assistant') reply.id = `${sessionName}#${n++}`; }
  return turns.flatMap((turn) => renderTurn(turn, thread));
}

function readReport(raw, payload = {}) { let last = ''; for (const row of transcriptRows(raw)) { const text = unwrap(textOf((() => { const payload = row.payload || row; return row.type === 'response_item' && payload.type === 'message' && payload.role === 'assistant' ? payload.content : null; })())); if (text) last = text; } return { text: last, settled: true }; }
module.exports = { parseChat: parseCodex, readReport, managedTurnRecovery: true };
