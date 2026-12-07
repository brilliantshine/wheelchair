'use strict';
const { textOf, unwrap, transcriptRows, itemAt, resetAt, toolDetail, resultText, foldResults, renderTurn, makeTool, consultationTool } = require('../hub-common');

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

function parseCodex(raw, thread, sessionName) {
  resetAt();
  const turns = [], calls = new Map(), privateIds = new Set();
  let codexTurn = false, codexHumanSeen = false;
  for (const row of transcriptRows(raw)) {
    const payload = row.payload || row;
    const content = payload.type === 'message' ? payload.content : row.message?.content;
    const text = unwrap(textOf(content));
    if (row.type === 'event_msg' && payload.type === 'task_started') { codexTurn = false; codexHumanSeen = false; continue; }
    if (row.type === 'turn_context' || payload.type === 'turn_context') { codexTurn = true; codexHumanSeen = false; continue; }
    const user = row.type === 'response_item' && (payload.type === 'message' ? payload.role : row.message?.role) === 'user';
    if (user && codexHumanSeen) { codexTurn = false; codexHumanSeen = false; }
    if (isCodexHuman(row, codexTurn, text)) { turns.push({ human: text, replies: [], at: itemAt(row) }); codexHumanSeen = true; }
    else codexReply(turns, row, calls, privateIds);
  }
  if (sessionName) { let n = 0; for (const turn of turns) for (const reply of turn.replies) if (reply.type === 'assistant') reply.id = `${sessionName}#${n++}`; }
  return turns.flatMap((turn) => renderTurn(turn, thread));
}

function readReport(raw, payload = {}) { let last = ''; for (const row of transcriptRows(raw)) { const text = unwrap(textOf((() => { const payload = row.payload || row; return row.type === 'response_item' && payload.type === 'message' && payload.role === 'assistant' ? payload.content : null; })())); if (text) last = text; } return { text: last, settled: true }; }
module.exports = { parseChat: parseCodex, readReport, managedTurnRecovery: true };
