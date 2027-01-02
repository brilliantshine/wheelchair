'use strict';

// What lead follow-through may publish, and what the transcript proves about one submission.
// Private follow-through data lives only under `follow_through` (thread, cards, sessions), `follow`,
// `follow_id` and `private` (queue and sent entries), and `follow_publication` and
// the approval ledgers. Recovery entries have source `follow-through`. The renderer rules are in
// connectors/hub-common.js.
const crypto = require('node:crypto');
const connectors = require('../../connectors');
const { FOLLOW_MARKER, FOLLOW_PROMPT, splitFollowTrailer, followHash, redactTokens, isFollowThroughTool, memoryCall } = require('../../connectors/hub-common');
const { isPlanningNotice } = require('./planning-contract.js');

const { PRIVATE_THREAD_FIELDS: PROJECT_LEAD_PRIVATE_FIELDS, PRIVATE_ENTRY_FIELDS, isStructuredRecord, publicStructuredEntry } = require('./project-lead-attachments.js');

const PRIVATE_KEYS = ['review_stub', 'follow_up', '_proposal', '_review_scope_saved', '_review_group_id', '_review_answer', '_review_press', '_review_child', '_done_row_presses', '_build_approved_at', '_plan_revision', '_plan_revision_pressed', '_build_handoffs', '_comparison_build', 'comparison_build', 'comparison_report', 'comparison_launch', 'comparison_instance', 'capture_grant', 'expected_version', 'follow_through', 'follow_publication', 'follow', 'follow_id', '_lead_input', '_refusal_origin', '_native_refusal_handled', '_empty_turn_origin', '_native_empty_turn_handled', '_native_empty_turn_streak', '_last_turn_source', 'receipt_binding', 'transcript_record', '_receipt_transcript_records', '_follow_update_delivery', '_follow_update_turn', '_follow_update_detached', '_follow_update_publications', '_project_follow_journal', '_project_follows', '_project_follow_pending', '_project_follow_ops', '_project_follow_recovery', '_project_delegations', '_project_schedules', '_project_schedule_runs', '_project_stopped_threads', '_project_lead_notices', ...PROJECT_LEAD_PRIVATE_FIELDS, ...PRIVATE_ENTRY_FIELDS];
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

// Only the trailer bound to this run may be widened, and only at settlement.
function publishRunReplies(thread, run) {
  const hash = run?.publication_hash;
  if (!hash || hash !== followHash(`${FOLLOW_MARKER}ref: ${run.run_id}`) || thread?._project_schedule_runs?.[run.run_id] !== run || thread.follow_publication?.[hash] !== 'private') return false;
  thread.follow_publication[hash] = 'replies';
  return true;
}

// For an input with no receipt of its own, such as a limit continuation.
function appendTrailer(thread, text, { show, ref, body = '', compact = false }) {
  // Some transcripts retain only the beginning and end of a long request.
  // Keep the entire policy in the prompt and its digest in the final receipt.
  if (compact) {
    const [id, proof, ...instructions] = body.replace(/\r\n/g, '\n').split('\n');
    const policy = 'The receipt id and proof follow these instructions.\n' + instructions.join('\n');
    text += `\n\n[wc:receipt-policy ${ref}]\n${policy}`;
    body = `${id}\n${proof}\npolicy: ${followHash(policy)}`;
  }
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
// its own text shows and the output after it stays private, unless the connector hosts steers as turns.
function inputShow({ midTurn, turnEnded, turnVisibility, steeredTurns }) {
  return midTurn && !steeredTurns && !turnEnded && turnVisibility !== 'public' ? 'input' : 'chat';
}

// What the lead's transcript shows for the submission whose trailer names `ref` as its `ref`, `id`
// or `proof`. A record id is shared by its recovery, so the latest such input wins; a proof is not.
// The input is found by that line exactly, never by comparing message text. Replies are then
// attributed by position, which does not prove they answer it. `public` says chat shows them.
// Pass the thread so its recorded visibility applies. `replies` are the assistant
// messages between that input and the next one; `followed` says another input came after it, so
// a later reply cannot be attributed to this one.
function transcriptEvidence(cli, raw, { ref, thread, sessionName } = {}) {
  const turns = [];
  if (connectors.manifest(cli)) connectors.hub(cli).parseChat(raw, {
    sessions: thread?.sessions, follow_publication: thread?.follow_publication,
    collectTurn: turn => turns.push(turn),
  }, sessionName);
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
    replies: replies.filter((item) => item.type === 'assistant').map(({ text, at, condensed }) => ({ text, at, ...(condensed ? { condensed } : {}) })),
    tools: replies.filter((item) => item.type === 'tool').length,
    followed: index < turns.length - 1,
  };
}

function internalEntry(entry) {
  return Boolean(require('./helper-recovery.js').privateEntry(entry) || entry?.source === 'follow-through' || entry?.source === 'follow_update' || entry?.source === 'linear-comment' || entry?.source === 'native_refusal' || entry?.source === 'native_empty_turn' || isPlanningNotice(entry)
    || (entry?.source === 'app' && typeof entry.text === 'string' && entry.text.startsWith(FOLLOW_PROMPT)));
}

// A saved planning report stays private however a later tool reads it: a field extraction carries
// neither the lookup command nor its marker, so chat also compares tool details with the saved text.
// Both sides are normalized the same way: JSON escapes, Read and `grep -n` prefixes (with or without
// a file name) and whitespace differences are dropped, and lines are joined with one space.
// A tool section is recognized when it shares any REPORT_RUN contiguous characters with the report,
// wherever they sit and whatever same-line text wraps them. The report's windows are a Set, so a
// check is linear in the section. Planning result admission bounds each report's size.
const REPORT_RUN = 24;
const REPORT_LINE = 12;
const reportPrints = new Map();
const checkedTools = new WeakMap();

function comparableLines(text) {
  return text.replace(/\\+[nrt]/g, '\n').replace(/\\+"/g, '"').split('\n')
    .map((line) => line.replace(/^[ \t]*(?:[^\s:]+:)?\d+(?:\t|→|:)/, '').replace(/\s+/g, ' ').trim()).filter(Boolean);
}

function reportPrint(report) {
  let print = reportPrints.get(report);
  if (print) return print;
  const lines = comparableLines(report);
  const text = lines.join(' ');
  const windows = new Set();
  for (let at = 0; at + REPORT_RUN <= text.length; at++) windows.add(text.slice(at, at + REPORT_RUN));
  const shortLines = new Set(lines.filter((line) => line.length >= REPORT_LINE && line.length < REPORT_RUN));
  print = { text, windows, shortLines };
  if (reportPrints.size >= 16) reportPrints.delete(reportPrints.keys().next().value);
  reportPrints.set(report, print);
  return print;
}

function savedReports(...threads) {
  return [...new Set(threads.flatMap((thread) => (thread?.sessions || []).map((session) => session.planning?.result?.report))
    .filter((report) => typeof report === 'string' && report.trim()))];
}

// `detail` is what chat would publish: the clipped input and result of one call.
function repeatsReport(detail, report) {
  const { text, windows, shortLines } = reportPrint(report);
  const sections = detail.split(/(?:^|\n\n)(?:Input|Result):\n/).filter(Boolean);
  return sections.some((section) => {
    const lines = comparableLines(section.replace(/\n\[cut: \d+ more characters\]$/, ''));
    const shown = lines.join(' ');
    if (text.length < REPORT_RUN && shown === text) return true;
    for (let at = 0; at + REPORT_RUN <= shown.length; at++) if (windows.has(shown.slice(at, at + REPORT_RUN))) return true;
    return lines.some((line) => shortLines.has(line));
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
  return steps.filter((step) => !step.internal && !isFollowThroughTool(step.label) && !memoryCall(step));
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
const INITIALIZE_CONTEXT = /^\[wc:init\]\n\[wc:context (succession|restart)\](?=\n|$)/;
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
  if (entry?.source === 'initialize' && typeof entry.text === 'string') {
    const match = INITIALIZE_CONTEXT.exec(entry.text);
    if (!match) return entry;
    const [marker, kind] = match;
    let state;
    try { state = JSON.parse(entry.text.slice(marker.length)); } catch { /* Keep the initialization marker. */ }
    const facts = Object.fromEntries(CONTEXT_FACTS.filter(key => ['string', 'boolean'].includes(typeof state?.[key]))
      .map(key => [key, state[key]]));
    if (kind === 'succession' && typeof state?.predecessor?.name === 'string') facts.predecessor = { name: state.predecessor.name };
    const text = Object.keys(facts).length ? `${marker}\n${JSON.stringify(facts)}` : marker;
    return { ...entry, text, ...(typeof entry.visible_text === 'string' ? { visible_text: text } : {}) };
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
    // Where an offloaded hidden body lives is the hub's business (Spec S4).
    if (record && typeof record === 'object' && (Object.hasOwn(record, 'text_ref') || Object.hasOwn(record, 'text_bytes'))) {
      const { text_ref: _ref, text_bytes: _bytes, ...rest } = record;
      record = rest;
    }
    if (isStructuredRecord(record)) {
      record = publicStructuredEntry(record);
    } else if (typeof record?.text === 'string' || typeof record?.visible_text === 'string') {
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
  privateResultStep, publicRecord, publicSteps, publicText, publishRunReplies, recordTrailer, redactTokens, savedReports, transcriptEvidence, visibilityOf,
  withoutReportSteps,
};
