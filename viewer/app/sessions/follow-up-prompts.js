'use strict';
// Text of automatic follow-ups, and which waiting messages are pinned
const followThrough = require('../follow-through.js');
const leadInput = require('../lead-input.js');


const REFUSAL_RECOVERY_SOURCE = 'native_refusal';
const EMPTY_TURN_RECOVERY_SOURCE = 'native_empty_turn';
const REFUSAL_CONTEXT_TOOLS = new Set(['wheelchair_read_context', 'wheelchair_ack_context']);

function emptyTurnFollowUpText() {
  return '[wc:from app] Your last turn ended without any visible reply. Check what already happened without repeating completed work or tool effects, then send your reply in chat (or explain if you are blocked).';
}

function refusalFollowUpText(refusal) {
  const rawTool = typeof refusal?.tool === 'string' ? refusal.tool.trim() : '';
  const tool = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(rawTool) ? rawTool : 'a tool';
  const tools = [...new Set((Array.isArray(refusal?.tools) ? refusal.tools : [])
    .filter(name => typeof name === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(name)
      && name !== rawTool && !REFUSAL_CONTEXT_TOOLS.has(name)))];
  const wheelchair = tools.filter(name => /^wheelchair_[a-z0-9_]+$/.test(name));
  const own = tools.filter(name => !name.startsWith('wheelchair_'));
  const toolsClause = (wheelchair.length ? ` Available Wheelchair tools: ${wheelchair.join(', ')}.` : '')
    + (own.length ? ` Available program's own tools: ${own.join(', ')}.` : '')
    || ' Use only the tools available in this session.';
  const intro = refusal?.declined === true
    ? `[wc:from app] The user declined ${tool}. Carry on with your current task without repeating that action or any completed work.`
    : `[wc:from app] ${tool} is not available in this session and calling it ended your turn. Carry on with your current task without repeating that action or any completed work.`;
  return `${intro}${toolsClause} If the task cannot continue without that action, stop and report through your role's normal path (a blocked result, a question to your starter, or your final answer saying why) rather than trying something similar.`;
}

function isRealQueuedInput(entry, ignoreId = null) {
  if (!entry || (ignoreId && entry.id === ignoreId)) return false;
  if (entry.source === REFUSAL_RECOVERY_SOURCE || entry.source === EMPTY_TURN_RECOVERY_SOURCE || entry.source === followThrough.SOURCE || entry.source === 'linear-comment') return false;
  if (entry.quiet === 'agent') return false;
  return true;
}

function isPinnedQueueEntry(entry) {
  return Boolean(
    isUnresolvedPinnedEntry(entry)
    || (entry?._lead_input && entry._lead_input.state !== 'no_effect' && leadInput.hasUnresolvedEntryReceipt(entry)),
  );
}

function dropUnpinnedRefusalFollowUps(thread, target) {
  if (!Array.isArray(target?.queue)) return false;
  const before = target.queue.length;
  target.queue = target.queue.filter(entry => ![REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE].includes(entry.source) || isPinnedQueueEntry(entry));
  if (target.queue.length !== before) {
    if (thread?.queues) thread.queues[target.name] = target.queue;
    return true;
  }
  return false;
}

function isUnresolvedPinnedEntry(entry) {
  return Boolean(
    (entry?._message_start_submit && entry?.submit_id) || (leadInput.hasUnresolvedEntryReceipt(entry)
    && (entry?._lead_input?.protocol === 'enrolled' || entry?._lead_input?.protocol === 'legacy')),
  );
}
module.exports = { REFUSAL_RECOVERY_SOURCE, EMPTY_TURN_RECOVERY_SOURCE, dropUnpinnedRefusalFollowUps, isUnresolvedPinnedEntry, isRealQueuedInput, isPinnedQueueEntry, refusalFollowUpText, emptyTurnFollowUpText };
