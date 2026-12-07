'use strict';
const { textOf, unwrap, transcriptRowRecords, transcriptRows, itemAt, resetAt, toolDetail, resultText, foldResults, renderTurn, makeTool } = require('../hub-common');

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

function parseAgy(raw, thread, sessionName) {
  resetAt();
  const turns = [], calls = [];
  let recognised = false, ordinal = 0;
  for (const rec of transcriptRowRecords(raw)) {
    const row = rec.row;
    if (!row || !['USER_INPUT', 'PLANNER_RESPONSE', 'GENERIC'].includes(row.type)) continue;
    recognised = true;
    if (row.type === 'USER_INPUT') {
      const content = typeof row.content === 'string' ? row.content : '';
      const request = content.match(/<USER_REQUEST>([\s\S]*?)<\/USER_REQUEST>/);
      turns.push({
        human: unwrap((request ? request[1] : content).trim()),
        silentCompact: !!request && request[1].trim() === '/compact',
        replies: [],
        at: itemAt(row),
        coord: agyCoord(rec, row, ordinal++),
      });
    } else if (turns.length && row.type === 'PLANNER_RESPONSE') {
      const text = typeof row.content === 'string' ? unwrap(row.content) : '';
      if (text) turns.at(-1).replies.push({ type: 'assistant', text, at: itemAt(row) });
      for (const call of Array.isArray(row.tool_calls) ? row.tool_calls : []) {
        const tool = makeTool(call.name, call.args, itemAt(row));
        turns.at(-1).replies.push(tool);
        calls.push({ item: tool, input: call.args });
      }
    } else if (turns.length && row.type === 'GENERIC') {
      const call = calls.shift();
      if (call) foldResults(new Map([[0, call]]), [[0, resultText(row.content).replace(/^(?:(?:Created At|Completed At):[^\r\n]*(?:\r?\n|$))+/, '')]]);
    }
  }
  if (!recognised && raw.trim()) return [{ type: 'notice', text: "Couldn't read this Antigravity transcript", at: new Date(0).toISOString() }];
  if (sessionName) { let n = 0; for (const turn of turns) for (const reply of turn.replies) if (reply.type === 'assistant') reply.id = `${sessionName}#${n++}`; }
  return turns.filter(turn => !(turn.silentCompact && turn.replies.length === 0)).flatMap((turn) => renderTurn(turn, thread));
}

function readReport(raw, payload = {}) { let last = ''; for (const row of transcriptRows(raw)) { const text = unwrap(textOf(row.type === 'PLANNER_RESPONSE' && typeof row.content === 'string' ? row.content : null)); if (text) last = text; } return { text: last, settled: true }; }
module.exports = { parseChat: parseAgy, readReport };
