'use strict';

// What lead follow-through may publish, and what the transcript proves about one submission.
// Private follow-through data lives only under `follow_through` (thread, cards, sessions), `follow`,
// `follow_id` and `private` (queue and sent entries), and `follow_publication` and
// the approval ledgers. Recovery entries have source `follow-through`. The renderer rules are in
// connectors/hub-common.js.
const crypto = require('node:crypto');
const connectors = require('../../connectors');
const { FOLLOW_MARKER, FOLLOW_PROMPT, splitFollowTrailer, followHash, redactTokens, isFollowThroughTool } = require('../../connectors/hub-common');
const { isPlanningNotice } = require('./planning-contract.js');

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

function internalEntry(entry) {
  return Boolean(entry?.source === 'follow-through' || isPlanningNotice(entry)
    || (entry?.source === 'app' && typeof entry.text === 'string' && entry.text.startsWith(FOLLOW_PROMPT)));
}

// A saved planning report stays private however a later tool reads it: a field extraction carries
// neither the lookup command nor its marker, so chat also compares tool details with the saved text.
// Both sides drop JSON escapes, line numbers and whitespace differences first.
const REPORT_BLOCK = 200;
// A report shorter than this must be a whole input or result, so a phrase hides nothing else.
const REPORT_PHRASE = 24;
// Any contiguous run of this many normalized characters shared with a saved report is recognizable
// draft text, wherever it sits in either text and whatever wraps it.
const REPORT_RUN = 24;
// A shorter standalone report line is recognized only if it is a single distinctive token.
const REPORT_TOKEN = 12;
const reportPrints = new Map();
const checkedTools = new WeakMap();

function comparable(text) {
  return text.replace(/\\+[nrt]/g, '\n').replace(/\\+"/g, '"').replace(/^[ \t]*\d+(?:\t|→)/gm, '').replace(/\s+/g, ' ').trim();
}

// The lines of a text, each without escapes, Read-style or grep -n prefixes and extra whitespace.
function comparableLines(text) {
  return text.replace(/\\+[nrt]/g, '\n').replace(/\\+"/g, '"').split('\n')
    .map((line) => line.replace(/^[ \t]*\d+(?:\t|→|:)/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

// A rolling hash of every REPORT_RUN-character window: linear in the text, constant work per window.
function* runHashes(text) {
  if (text.length < REPORT_RUN) return;
  const base = 257;
  let power = 1;
  for (let i = 1; i < REPORT_RUN; i++) power = Math.imul(power, base) >>> 0;
  let hash = 0;
  for (let i = 0; i < text.length; i++) {
    if (i >= REPORT_RUN) hash = (hash - Math.imul(text.charCodeAt(i - REPORT_RUN), power)) >>> 0;
    hash = (Math.imul(hash, base) + text.charCodeAt(i)) >>> 0;
    if (i >= REPORT_RUN - 1) yield { hash, end: i + 1 };
  }
}

// One short word-like token such as DRAFT-PLATYPUS-TAG: no spaces, a marker character, long enough.
function distinctiveToken(line) {
  return line.length >= REPORT_TOKEN && line.length < REPORT_RUN && !/\s/.test(line) && /[-_\d]/.test(line);
}

// The report in consecutive blocks, so a long report is recognized from its clipped start or from
// a range read out of its middle or end.
function reportPrint(report) {
  let print = reportPrints.get(report);
  if (print) return print;
  const text = comparable(report);
  const blocks = [];
  for (let at = 0; at + REPORT_BLOCK <= text.length; at += REPORT_BLOCK) blocks.push(text.slice(at, at + REPORT_BLOCK));
  blocks.push(text.length > REPORT_BLOCK ? text.slice(-REPORT_BLOCK) : text);
  const runs = new Set();
  for (const { hash } of runHashes(text)) runs.add(hash);
  const tokens = new Set(comparableLines(report).filter((line) => distinctiveToken(line)));
  print = { text, blocks, runs, tokens };
  if (reportPrints.size >= 64) reportPrints.delete(reportPrints.keys().next().value);
  reportPrints.set(report, print);
  return print;
}

function savedReports(...threads) {
  return [...new Set(threads.flatMap((thread) => (thread?.sessions || []).map((session) => session.planning?.result?.report))
    .filter((report) => typeof report === 'string' && report.trim()))];
}

// `detail` is what chat would publish: the clipped input and result of one call.
function repeatsReport(detail, report) {
  const print = reportPrint(report);
  const { text, blocks } = print;
  const sections = detail.split(/(?:^|\n\n)(?:Input|Result):\n/).filter(Boolean);
  return sections.some((section) => {
    const cut = /\n\[cut: \d+ more characters\]$/.test(section);
    const shown = comparable(section.replace(/\n\[cut: \d+ more characters\]$/, ''));
    if (text.length < REPORT_PHRASE) return shown === text;
    if (blocks.some((block) => shown.includes(block))) return true;
    // Any 24-character run shared with the report, however it is wrapped; a hash hit is confirmed.
    for (const { hash, end } of runHashes(shown)) {
      if (print.runs.has(hash) && text.includes(shown.slice(end - REPORT_RUN, end))) return true;
    }
    // A short distinctive standalone line, with or without a grep or line-number prefix.
    if (comparableLines(section.replace(/\n\[cut: \d+ more characters\]$/, '')).some((line) => print.tokens.has(line))) return true;
    // Other output came first and the clip left only the report's opening.
    const opening = cut ? shown.lastIndexOf(text.slice(0, REPORT_PHRASE)) : -1;
    return opening >= 0 && text.startsWith(shown.slice(opening));
  });
}

function withoutReportSteps(items, reports) {
  if (!reports.length) return items;
  const key = JSON.stringify(reports.map((report) => followHash(report)));
  return items.filter((item) => {
    if (item.type !== 'tool' || !item.detail) return true;
    let checked = checkedTools.get(item);
    if (checked?.key !== key || checked.detail !== item.detail) {
      checked = { key, detail: item.detail, repeats: reports.some((report) => repeatsReport(item.detail, report)) };
      checkedTools.set(item, checked);
    }
    return !checked.repeats;
  });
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
  const containsPrivateNote = entry => entry?.source === 'result' && (BUILD_RESULT_NOTICE.test(entry.text || '') || isPlanningNotice(entry))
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
  privateResultStep, publicRecord, publicSteps, publicText, recordTrailer, redactTokens, savedReports, transcriptEvidence, visibilityOf,
  withoutReportSteps,
};
