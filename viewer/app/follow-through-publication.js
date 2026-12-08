'use strict';

// What lead follow-through may publish, and what the transcript proves about one submission.
// Private follow-through data lives only under `follow_through` (thread, cards, sessions), `follow`,
// `follow_id` and `private` (queue and sent entries), and `follow_publication` and
// the approval ledgers. Recovery entries have source `follow-through`. The renderer rules are in
// connectors/hub-common.js.
const crypto = require('node:crypto');
const connectors = require('../../connectors');
const { FOLLOW_MARKER, FOLLOW_PROMPT, splitFollowTrailer, followHash, redactTokens, isFollowThroughTool } = require('../../connectors/hub-common');

const PRIVATE_KEYS = ['review_stub', '_review_answer', '_review_press', '_review_child', '_done_row_presses', '_build_approved_at', '_build_handoffs', 'follow_through', 'follow_publication', 'follow', 'follow_id', '_lead_input', 'receipt_binding', 'transcript_record', '_receipt_transcript_records'];
const SHOWS = ['chat', 'replies', 'input', 'private'];

function newToken() {
  return `wcft-${crypto.randomBytes(16).toString('hex')}`;
}

// Records what chat shows for a submission that already carries its trailer. Save the thread
// before dispatching it. The trailer must be unique to the submission and stable across its
// retries; recording the same one again can only narrow what is shown.
function recordTrailer(thread, submitted, show) {
  if (!SHOWS.includes(show)) throw new Error(`unknown follow-through visibility: ${show}`);
  const { trailer } = splitFollowTrailer(submitted);
  if (!trailer) throw new Error('follow-through trailer is missing');
  const hash = followHash(trailer);
  const published = thread.follow_publication ||= {};
  const before = published[hash];
  // `replies` and `input` each hide what the other shows, so the two together hide everything.
  if (!before || before === 'chat') published[hash] = show;
  else if (show !== 'chat' && show !== before) published[hash] = 'private';
  return submitted;
}

// For an input with no receipt of its own, such as a limit continuation.
function appendTrailer(thread, text, { show, ref, body = '' }) {
  if (typeof ref !== 'string' || !/^[\w-]+$/.test(ref)) throw new Error('follow-through trailer needs a ref');
  return recordTrailer(thread, `${text}${FOLLOW_MARKER}ref: ${ref}${body ? `\n${body}` : ''}`, show);
}

// The visibility a continuation of this input must carry. Anything unknown stays private.
// Limit continuation and recovery entries record theirs as `private: true|false`.
function visibilityOf(entry) {
  if (!entry || typeof entry.text !== 'string' || entry.source === 'consultation') return 'private';
  if (typeof entry.private === 'boolean') return entry.private ? 'private' : 'replies';
  const text = entry.text;
  if (text.startsWith('[wc:role]') || text.startsWith('[wc:from ') || text.startsWith(FOLLOW_PROMPT)) return 'private';
  // A continuation is only as public as what it continued, which its text does not say.
  if (text.startsWith('[wc:context switch]') || text === 'Continue.') return 'private';
  return 'replies';
}

// What a user input must be recorded as. Sent into a running turn that is not known to be public,
// its own text shows and the output after it stays private.
function inputShow({ midTurn, turnEnded, turnVisibility }) {
  return midTurn && !turnEnded && turnVisibility !== 'public' ? 'input' : 'chat';
}

// What the lead's transcript shows for the submission whose trailer names `ref` as its `ref`, `id`
// or `proof`. A record id is shared by its recovery, so the latest such input wins; a proof is not.
// The input is found by that line exactly, never by comparing message text. Replies are then
// attributed by position, which does not prove they answer it. `public` says chat shows them.
// Pass the thread so its recorded visibility applies. `replies` are the assistant
// messages between that input and the next one; `followed` says another input came after it, so
// a later reply cannot be attributed to this one.
function transcriptEvidence(cli, raw, { ref, thread } = {}) {
  const turns = [];
  if (connectors.manifest(cli)) connectors.hub(cli).parseChat(raw, { follow_publication: thread?.follow_publication, collectTurn: (turn) => turns.push(turn) });
  const lines = [`ref: ${ref}`, `id: ${ref}`, `proof: ${ref}`];
  const index = turns.findLastIndex((turn) => {
    const { trailer } = splitFollowTrailer(turn.human);
    return trailer && (!thread || Object.hasOwn(thread.follow_publication || {}, followHash(trailer)))
      && trailer.split('\n').some((line) => lines.includes(line));
  });
  if (index < 0) return { seen: false, public: false, replies: [], tools: 0, followed: false };
  const { replies } = turns[index];
  return {
    seen: true,
    public: !turns[index].repliesHidden,
    replies: replies.filter((item) => item.type === 'assistant').map(({ text, at }) => ({ text, at })),
    tools: replies.filter((item) => item.type === 'tool').length,
    followed: index < turns.length - 1,
  };
}

// Changes whenever the recorded visibility does, so parsed transcripts are not reused across it.
function publicationKey(thread) {
  return thread?.follow_publication ? followHash(JSON.stringify(thread.follow_publication)) : '';
}

function internalEntry(entry) {
  return Boolean(entry?.source === 'follow-through'
    || (entry?.source === 'app' && typeof entry.text === 'string' && entry.text.startsWith(FOLLOW_PROMPT)));
}

// `internal` is set by the machine for bookkeeping and by the hub for a private turn's activity.
function publicSteps(steps) {
  return steps.filter((step) => !step.internal && !isFollowThroughTool(step.label));
}

// A machine label may cut the marker off. Match only a prefix of an actual saved
// result notification, while it is still queued or after it has been dispatched.
function privateResultStep(thread, step) {
  const fragments = [step.label, step.key].map((value) => {
    if (typeof value !== 'string') return null;
    const start = value.indexOf('[wc:from ');
    return start < 0 ? null : value.slice(start).replace(/…$/, '');
  }).filter(Boolean);
  if (!fragments.length) return false;
  const containsPrivateNote = entry => entry?.source === 'result' && BUILD_RESULT_NOTICE.test(entry.text || '')
    && fragments.some(fragment => entry.text.startsWith(fragment));
  return (thread.sent || []).some(containsPrivateNote)
    || Object.values(thread.queues || {}).some(queue => Array.isArray(queue) && queue.some(containsPrivateNote));
}

// A restart or import context carries private follow-through state inside its text. Publish only
// the marker and the few facts that name the restart.
const LEAD_CONTEXT = /^\[wc:context (?:restart|import)\]/;
const CONTEXT_FACTS = ['thread', 'title', 'assistant', 'project_lead', 'by'];
const BUILD_RESULT_NOTICE = /^(\[wc:from [^\]\r\n]+\] result) \[build-result-card [^\]\r\n]+\]/;

function publicContext(entry) {
  if (typeof entry?.text === 'string' && entry.source === 'result') {
    return {
      ...entry,
      text: entry.text.replace(BUILD_RESULT_NOTICE, '$1'),
      ...(typeof entry.visible_text === 'string' ? { visible_text: entry.visible_text.replace(BUILD_RESULT_NOTICE, '$1') } : {}),
    };
  }
  if (entry?.source !== 'context' || typeof entry.text !== 'string') return entry;
  const marker = LEAD_CONTEXT.exec(entry.text)?.[0];
  if (!marker) return entry;
  let text = marker;
  try {
    const state = JSON.parse(entry.text.split('\n')[1]);
    const facts = Object.entries(state).filter(([key]) => CONTEXT_FACTS.includes(key));
    if (facts.length) text = `${marker} Thread state:\n${JSON.stringify(Object.fromEntries(facts))}`;
  } catch { /* A context without readable state publishes its marker alone. */ }
  return { ...entry, text, ...(typeof entry.visible_text === 'string' && LEAD_CONTEXT.test(entry.visible_text) ? { visible_text: text } : {}) };
}

function publicText(text, thread) {
  if (typeof text !== 'string') return text;
  const split = splitFollowTrailer(text);
  return split.trailer && Object.hasOwn(thread?.follow_publication || {}, followHash(split.trailer))
    ? split.text : text;
}

function publicRecord(record) {
  if (!record || typeof record !== 'object') return record;
  const hasSteps = Array.isArray(record.steps);
  if (!hasSteps && !PRIVATE_KEYS.some((key) => Object.hasOwn(record, key))) return record;
  const copy = { ...record };
  for (const key of PRIVATE_KEYS) delete copy[key];
  if (hasSteps) copy.steps = publicSteps(record.steps);
  return copy;
}

function publicEntries(entries, thread) {
  return entries.filter((entry) => !internalEntry(entry)).map((entry) => {
    let record = publicRecord(publicContext(entry));
    if (typeof record?.text === 'string' || typeof record?.visible_text === 'string') {
      record = { ...record };
      if (typeof record.text === 'string') record.text = publicText(record.text, thread);
      if (typeof record.visible_text === 'string') record.visible_text = publicText(record.visible_text, thread);
    }
    if (typeof record?.private !== 'boolean') return record;
    const { private: _, ...rest } = record;
    return rest;
  });
}

module.exports = {
  PRIVATE_KEYS, FOLLOW_MARKER, FOLLOW_PROMPT, appendTrailer, inputShow, internalEntry, newToken, publicContext, publicEntries,
  privateResultStep, publicRecord, publicSteps, publicText, publicationKey, recordTrailer, redactTokens, transcriptEvidence, visibilityOf,
};
