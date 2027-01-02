'use strict';

const { createHash } = require('node:crypto');

// Lead follow-through publication. The hub appends a trailer to a lead input and records the
// trailer's hash on the thread; only a recorded trailer changes what chat shows, so one a person
// typed stays visible. `chat` strips the trailer, `replies` also hides the input, `input` hides the
// replies (an input sent into a private turn), `private` hides the whole turn. Record ids and receipt proofs are tokens that never appear in chat.
const FOLLOW_MARKER = '\n\n[wc:follow-through]\n';
const FOLLOW_PROMPT = '[wc:context follow-through]';
const FOLLOW_UPDATE_PREFIX = '[wc:follow-update ';
const FOLLOW_TOKEN = /wcft-[0-9a-f]{32}/g;
const FOLLOW_CALL = /wcft-[0-9a-f]{32}|\bproof\\*["']?\s*:\s*\\*["']?[0-9a-f]{32}\b|card\.js\\*["']?\s+disposition\b|\[build-result-card [0-9a-f-]{36}\]/;

function splitFollowTrailer(text) {
  const value = String(text || '').replace(/\r\n/g, '\n');
  const start = value.lastIndexOf(FOLLOW_MARKER);
  if (start < 0) return { text: value, trailer: null };
  const tail = value.slice(start);
  const style = tail.indexOf('\n\n[wc:style]\n');
  const trailer = (style < 0 ? tail : tail.slice(0, style)).trimEnd();
  const compact = /^ref: ([\w-]+)\nid: wcft-[a-f0-9]{32}\nproof: wcft-[a-f0-9]{32}\npolicy: ([a-f0-9]{64})$/.exec(trailer.slice(FOLLOW_MARKER.length));
  let end = start;
  if (compact) {
    const marker = `\n\n[wc:receipt-policy ${compact[1]}]\n`;
    end = value.lastIndexOf(marker, start);
    if (end < 0 || followHash(value.slice(end + marker.length, start)) !== compact[2]) {
      // A clipped transcript cannot reconstruct the human row. The durable
      // sent entry supplies it, but only a registered receipt can hide it.
      if (/\n<truncated \d+ bytes>\n/.test(value.slice(0, start))) return { text: '', trailer, truncated: true };
      return { text: value, trailer: null };
    }
  }
  return { text: value.slice(0, end) + (style < 0 ? '' : tail.slice(style)), trailer };
}

function followHash(trailer) {
  return createHash('sha256').update(trailer).digest('hex');
}

function normalizeFollowUpdateText(text) {
  return unwrap(stripStyleTrailer(String(text || '').replace(/\r\n?/g, '\n')));
}

function followUpdateHash(text) {
  return createHash('sha256').update(normalizeFollowUpdateText(text)).digest('hex');
}

function isTrustedFollowUpdateTurn(humanText, thread) {
  if (typeof humanText !== 'string' || !humanText.startsWith(FOLLOW_UPDATE_PREFIX)) return false;
  const lineEnd = humanText.indexOf('\n');
  const firstLine = lineEnd < 0 ? humanText : humanText.slice(0, lineEnd);
  if (!firstLine.endsWith(']')) return false;
  const submitId = firstLine.slice(FOLLOW_UPDATE_PREFIX.length, -1);
  if (!submitId) return false;
  const pubs = thread?._follow_update_publications;
  const expected = pubs && Object.hasOwn(pubs, submitId) && typeof pubs[submitId] === 'string' ? pubs[submitId] : null;
  const matched = Boolean(expected && followUpdateHash(humanText) === expected);
  thread?.collectFollowUpdate?.(submitId, matched ? expected : null);
  return matched;
}

// Saved text delivered as data inside a trailer. One line of JSON in which, inside every string,
// `[` and the line separators are escaped, so quoted text can never form a trailer marker, a style
// block or a `proof:`/`id:` line. JSON.parse of the returned text restores the value exactly.
function encodeFollowData(value) {
  const escape = (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
  return JSON.stringify(value).replace(/"(?:[^"\\]|\\.)*"/g, (literal) => literal.replace(/[\u007f-\u009f\u2028\u2029[]/g, escape));
}

function publication(human, thread) {
  const split = splitFollowTrailer(human);
  const hash = split.trailer && followHash(split.trailer);
  const show = hash && thread?.follow_publication?.[hash];
  if (hash) thread?.collectPublication?.(hash, show);
  if (show) return { text: split.text, show, hash, truncated: split.truncated };
  // Older transcripts may clip the policy inside the receipt. Redact only
  // when both retained ends match the exact registered sent trailer.
  // Never substitute it into the transcript that proves delivery.
  if (split.trailer?.includes('<truncated ')) {
    const ref = /^ref: ([\w-]+)\nid: wcft-[a-f0-9]{32}\nproof: wcft-[a-f0-9]{32}\n/.exec(split.trailer.slice(FOLLOW_MARKER.length));
    const parts = split.trailer.split(/\n<truncated (\d+) bytes>\n/);
    if (ref && parts.length === 3 && parts[2]) {
      const original = splitFollowTrailer(thread?.sent?.find(entry => entry.submit_id === ref[1])?.text).trailer;
      if (original?.startsWith(parts[0]) && original.endsWith(parts[2])
          && Buffer.byteLength(original) === Buffer.byteLength(parts[0] + parts[2]) + Number(parts[1])) {
        const key = followHash(original);
        const visibility = thread.follow_publication?.[key];
        thread.collectPublication?.(key, visibility);
        if (visibility) return { text: split.text, show: visibility, hash: key };
      }
    }
  }
  return { text: String(human || ''), show: null };
}

function redactTokens(text) {
  return typeof text === 'string' ? text.replace(FOLLOW_TOKEN, '[private]') : text;
}

// The command a lead reads a private planning report with. Between its words a transcript may hold
// quotes, argv commas, or the escapes of a command nested in JSON or a script.
const PLANNING_CALL = /\bwc\.js(?:[\\"',\s]|(?<=\\)[nrt])+session(?:[\\"',\s]|(?<=\\)[nrt])+planning-result\b/;
const PRIVATE_PLANNING_RESULT = 'wc_private_planning_result';
const PLANNING_OUTPUT = new RegExp('"' + PRIVATE_PLANNING_RESULT + /\\?"\s*:\s*true\b/.source);

const LINEAR_COMMENT_CALL = /\bwc\.js(?:[\\"',\s]|(?<=\\)[nrt])+linear-comment(?:[\\"',\s]|(?<=\\)[nrt])+(?:read|decline|handoff|reply)\b/;
const LINEAR_COMMENT_TOOL = /(?:^|__)wheelchair_linear_comment$/;

function privateLinearCommentCall(name, input) {
  return LINEAR_COMMENT_TOOL.test(name || '') || LINEAR_COMMENT_CALL.test(callText(input));
}

function callText(value) { return typeof value === 'string' ? value : JSON.stringify(value ?? ''); }

// For a call's input or step label. Naming the planning command in output does not hide the step.
function privateCall(value) {
  const text = callText(value);
  return FOLLOW_CALL.test(text) || PLANNING_CALL.test(text) || LINEAR_COMMENT_CALL.test(text);
}

function publicReplies(replies) {
  return replies.filter((item) => !item.internal)
    .map((item) => (item.type === 'assistant' ? { ...item, text: redactTokens(item.text) } : item));
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((item) => item && ['text', 'input_text', 'output_text'].includes(item.type))
    .map((item) => item.text || '')
    .join('');
}

function unwrap(text) {
  return String(text || '')
    .replace(/<pasted_content\s+id=[^>]*>/g, '')
    .replace(/<\/pasted_content\s+id=[^>]*>/g, '')
    .trim();
}

function stripStyleTrailer(text) {
  return String(text || '').replace(/\n\n\[wc:style\]\n[\s\S]*$/, '');
}

function cardBubble(text) {
  const match = text.match(/^\[card [^\]]+\] (.*)$/s);
  if (!match) return null;
  // A sudo result carries the command's whole output; the bubble keeps its first line.
  if (/^(?:(?:sudo )?ran:|run failed:|cancelled(?:\n|$))/.test(match[1])) return match[1].split('\n', 1)[0];
  return match[1]
    .replace(/^picked:\s*/i, 'Picked ')
    .replace(/^removed:\s*/i, 'Removed ')
    .replace(/^talk about:\s*/i, 'Talk about: ');
}

function transcriptRowRecords(raw, base = 0) {
  const buf = Buffer.from(String(raw || ''), 'utf8');
  const records = [];
  let start = 0;
  while (start < buf.length) {
    const nl = buf.indexOf(0x0a, start);
    const end = nl === -1 ? buf.length : nl;
    const line = buf.toString('utf8', start, end).replace(/\r$/, '');
    if (line) {
      try {
        records.push({ row: JSON.parse(line), offset: base + start, end: base + (nl === -1 ? buf.length : nl + 1) });
      } catch {
        // Ignore malformed JSONL lines, matching transcriptRows behavior.
      }
    }
    if (nl === -1) break;
    start = nl + 1;
  }
  return records;
}

function transcriptRows(raw) {
  return transcriptRowRecords(raw).map((rec) => rec.row);
}



// A line without a timestamp takes the previous line's: stamping it "now" would sort it after
// every card, and the page places cards by time.
let lastAt = null;
function resetAt(at = null) { lastAt = at; }
function currentAt() { return lastAt; }
function itemAt(row) {
  const at = row.timestamp || row.payload?.timestamp || row.message?.timestamp || row.created_at;
  if (at) lastAt = at;
  return at || lastAt || new Date(0).toISOString();
}

// Spec "tool calls": a call is one line, expandable, with its result folded in. `detail` is the
// call's input and, once it arrives, its result, each cut to DETAIL_LIMIT characters.
const DETAIL_LIMIT = 2000;
function clip(value) {
  let text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  text = text === undefined ? '' : text;
  if (text.length <= DETAIL_LIMIT) return text;
  return `${text.slice(0, DETAIL_LIMIT)}\n[cut: ${text.length - DETAIL_LIMIT} more characters]`;
}

function toolDetail(input, result) {
  const parts = [];
  if (input !== undefined && input !== '') parts.push(`Input:\n${clip(input)}`);
  if (result !== undefined) parts.push(`Result:\n${clip(result)}`);
  return parts.join('\n\n');
}

function resultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return textOf(content);
  return content === undefined ? '' : JSON.stringify(content);
}

const consultationPattern = /WC_PROJECT_LEAD_CONSULTATION|\b(?:assistant\s+consult|project-lead\s+consult-reply)\b/;
function consultationText(value) { return typeof value === 'string' ? value : JSON.stringify(value ?? ''); }
function consultationCall(input) { return consultationPattern.test(consultationText(input)); }
function consultationTool(item) { item.text = 'Project lead consultation'; item.detail = ''; }
const memoryPattern = /\bproject[-_]lead(?:[\s_./:-]+|\\*["']\s*,\s*\\*["'])memory(?:[-_](?:save|correct))?\b|\\*["']action\\*["']\s*:\s*\\*["']memory(?:-save|-correct)?\\*["']|memory_result\\*["']\s*:\s*true/;
function memoryCall(input) { return memoryPattern.test(consultationText(input)); }
function memoryTool(item) { item.text = 'Project memory'; item.detail = ''; }
function makeTool(name, input, at) {
  const item = { type: 'tool', text: name || 'tool call', at, detail: '' };
  if (privateLinearCommentCall(name, input)) return { ...item, internal: true };
  if (memoryCall(name) || memoryCall(input)) memoryTool(item); else if (consultationCall(input)) consultationTool(item); else item.detail = toolDetail(input);
  if (privateCall(input)) item.internal = true;
  return item;
}
// Folds a result row into the tool item its id names. Returns true when the row was a result.
function foldResults(calls, found) {
  for (const [id, result] of found) {
    const call = calls.get(id);
    if (call && !call.item.internal) {
      const content = Array.isArray(result)
        ? result.filter(item => !(item && item.type === 'text' && typeof item.text === 'string' && item.text.trimStart().startsWith('[wc:reply-due]')))
        : result;
      const output = resultText(content).replace(/(?:^|\n\s*\n)\[wc:reply-due\][^\n]*(?=\n\s*\n|$)/g, '');
      if (FOLLOW_CALL.test(output) || PLANNING_OUTPUT.test(output)) call.item.internal = true;
      if (call.item.text === 'Project memory' || memoryCall(output)) memoryTool(call.item);
      else if (call.item.text === 'Project lead consultation' || /consultation_result\\*[\"']\s*:\s*true/.test(output)) consultationTool(call.item);
      else call.item.detail = toolDetail(call.input, output);
    }
  }
  return found.length > 0;
}



function attachTranscriptRecord(human, coord, cardText) {
  if (!coord) return human;
  // Keep the card ID and action available for echo matching without exposing the envelope.
  const record = cardText ? { ...coord, cardHash: coord.publicationHash || followHash(cardText.trim()) } : coord;
  return { ...human, _transcript_record: record };
}

const publicRows = new WeakMap();
function stripPrivateChatFields(item) {
  if (!item || typeof item !== 'object' || !Object.hasOwn(item, '_transcript_record')) return item;
  if (Object.isFrozen(item) && publicRows.has(item)) return publicRows.get(item);
  const { _transcript_record, ...pub } = item;
  if (Object.isFrozen(item)) publicRows.set(item, Object.freeze(pub));
  return pub;
}

function matchTranscriptRecord(item, target) {
  if (!item || item.type !== 'human') return false;
  const coord = item._transcript_record;
  if (!coord || !target || typeof target !== 'object') return false;

  const coordConv = coord.conversation_id ? String(coord.conversation_id) : null;
  const targetConv = target.conversation_id ? String(target.conversation_id) : (target.session_id ? String(target.session_id) : null);
  if (coordConv && targetConv && coordConv !== targetConv) return false;

  const coordTurn = coord.turn_id != null && coord.turn_id !== '' ? String(coord.turn_id) : null;
  const targetTurn = target.turn_id != null && target.turn_id !== '' ? String(target.turn_id) : null;
  if (coordTurn && targetTurn && coordTurn !== targetTurn) return false;

  const coordUuid = typeof coord.uuid === 'string' && coord.uuid ? coord.uuid : null;
  const targetUuid = typeof target.uuid === 'string' && target.uuid ? target.uuid : null;
  if (coordUuid && targetUuid) return coordUuid === targetUuid;

  if (Number.isInteger(target.offset)) {
    if (coord.offset === target.offset) return true;
    if (Array.isArray(coord.offsets) && coord.offsets.includes(target.offset)) return true;
    return false;
  }

  if (Number.isInteger(target.ordinal) && Number.isInteger(coord.ordinal)) {
    return coord.ordinal === target.ordinal;
  }

  return false;
}

function snapshotTurn(turn, thread) {
  // A later tool result can change parser-owned replies. Published rows retain
  // their original content so cache proofs can reuse stable row identities.
  return renderTurn(turn, thread).map((row) => Object.freeze({ ...row }));
}

function renderTurn(turn, thread) {
  thread?.collectTurn?.(turn);
  const published = publication(turn.human, thread);
  // Keep the registered trailer identity private along with transcript coordinates.
  const coord = published.hash && turn.coord ? { ...turn.coord, publicationHash: published.hash } : turn.coord;
  if (published.truncated) {
    turn.repliesHidden = published.show === 'private' || published.show === 'input' || Boolean(!turn.steered && turn.after?.repliesHidden);
    return turn.repliesHidden ? [] : publicReplies(turn.replies);
  }
  // Publication rules remain authoritative even for a receipt-bound user message.
  const literal = (!published.show || published.show === 'chat' || published.show === 'input') && thread?.literalStructuredTurn?.(turn);
  if (literal) {
    turn.repliesHidden = published.show === 'input' || Boolean(!turn.steered && turn.after?.repliesHidden);
    return [attachTranscriptRecord({ type: 'human', text: literal.text, at: turn.at }, coord),
      ...(turn.repliesHidden ? [] : publicReplies(turn.replies))];
  }
  let humanText = stripStyleTrailer(published.text);
  if (humanText.startsWith('[wc:init]\n')) humanText = humanText.slice('[wc:init]\n'.length);
  const trustedFollowUpdate = published.show !== 'replies' && isTrustedFollowUpdateTurn(humanText, thread);
  const hidden = published.show === 'private' || trustedFollowUpdate || (published.show !== 'replies'
    && (humanText.startsWith('[wc:role]') || humanText.startsWith('[wc:from ') || humanText.startsWith(FOLLOW_PROMPT)));
  // `after` is the turn this input landed in the middle of: its output cannot be told apart.
  turn.repliesHidden = hidden || published.show === 'input' || Boolean(!turn.steered && turn.after?.repliesHidden);
  if (hidden) return [];
  const replies = turn.repliesHidden ? [] : publicReplies(turn.replies);
  if (published.show === 'replies') return replies;
  if (humanText.startsWith('[wc:context switch]')) return replies;
  if (humanText.startsWith('[wc:context succession]')) {
    let predecessor = 'previous lead';
    try { predecessor = JSON.parse(humanText.slice('[wc:context succession]'.length).trim())?.predecessor?.name || predecessor; } catch { /* Keep the fallback label. */ }
    return [{ type: 'context', text: `Lead took over from ${predecessor} (account change)`, context: 'succession', at: turn.at }, ...replies];
  }
  if (humanText.startsWith('[wc:context stub]')) {
    return [
      { type: 'context', text: thread.parent ? `Started from ${thread.parent_title || 'parent thread'}` : 'Started from a saved idea', context: 'stub', at: turn.at },
      ...replies,
    ];
  }
  if (humanText.startsWith('[wc:context import]')) {
    return [{ type: 'context', text: 'Imported from a handoff', context: 'import', at: turn.at }, ...replies];
  }
  if (humanText.startsWith('[wc:context restart]')) {
    let text = 'Lead restarted';
    try {
      const state = JSON.parse(humanText.replace(/^\[wc:context restart\](?: Thread state:)?\n/, ''));
      if (state?.assistant === true) text = 'Assistant restarted · starting fresh';
      else if (state?.project_lead === true) text = 'Project lead restarted · starting fresh';
      else if (state?.by === 'assistant') text = 'Lead restarted by your assistant';
    } catch { /* Older or malformed restart contexts keep the original label. */ }
    return [{ type: 'context', text, context: 'restart', at: turn.at }, ...replies];
  }
  for (const [marker, by, label] of [
    ['[wc:assistant] ', 'assistant', 'Your assistant'],
    ['[wc:project-lead] ', 'project-lead', 'Your project lead'],
  ]) {
    if (humanText.startsWith(marker)) {
      const text = humanText.slice(marker.length);
      const bubble = cardBubble(text);
      const human = bubble
        ? { type: 'human', text: `${label}: ${bubble}`, card: true, by, at: turn.at }
        : { type: 'human', text, by, at: turn.at };
      return [attachTranscriptRecord(human, coord, bubble && humanText), ...replies];
    }
  }
  const bubble = cardBubble(humanText);
  const human = bubble
    ? { type: 'human', text: bubble, card: true, at: turn.at }
    : { type: 'human', text: humanText, at: turn.at };
  return [attachTranscriptRecord(human, coord, bubble && humanText), ...replies];
}









module.exports = { FOLLOW_MARKER, FOLLOW_PROMPT, FOLLOW_UPDATE_PREFIX, PRIVATE_PLANNING_RESULT, splitFollowTrailer, followHash, normalizeFollowUpdateText, followUpdateHash, isTrustedFollowUpdateTurn, encodeFollowData, redactTokens, isFollowThroughTool: privateCall, privateLinearCommentCall, textOf, unwrap, stripStyleTrailer, cardBubble, transcriptRows, itemAt, resetAt, currentAt, toolDetail, resultText, foldResults, renderTurn, snapshotTurn, makeTool, consultationTool, consultationCall, memoryTool, memoryCall, transcriptRowRecords, stripPrivateChatFields, matchTranscriptRecord };
