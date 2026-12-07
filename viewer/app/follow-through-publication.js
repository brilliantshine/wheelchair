'use strict';

// What lead follow-through may publish, and what the transcript proves about one submission.
// Private follow-through data lives only under `follow_through` (thread, cards, sessions), `follow`
// and `follow_id` (queue and sent entries) and `follow_publication` (thread). Recovery entries have
// source `follow-through`. The renderer rules are in
// connectors/hub-common.js.
const crypto = require('node:crypto');
const connectors = require('../../connectors');
const { FOLLOW_MARKER, FOLLOW_PROMPT, splitFollowTrailer, followHash, redactTokens } = require('../../connectors/hub-common');

const PRIVATE_KEYS = ['follow_through', 'follow_publication', 'follow', 'follow_id'];
const RANK = { chat: 0, replies: 1, private: 2 };

function newToken() {
  return `wcft-${crypto.randomBytes(16).toString('hex')}`;
}

// Records what chat shows for this submission and returns the text to submit. Save the thread
// before dispatching it. `ref` is unique to the submission and stable across its retries; a
// second call for the same trailer can only narrow what is shown.
function appendTrailer(thread, text, { show, ref, body = '' }) {
  if (!Object.hasOwn(RANK, show)) throw new Error(`unknown follow-through visibility: ${show}`);
  if (typeof ref !== 'string' || !/^[\w-]+$/.test(ref)) throw new Error('follow-through trailer needs a ref');
  const submitted = `${text}${FOLLOW_MARKER}ref: ${ref}${body ? `\n${body}` : ''}`;
  const hash = followHash(splitFollowTrailer(submitted).trailer);
  const published = thread.follow_publication ||= {};
  if (!Object.hasOwn(published, hash) || RANK[show] > RANK[published[hash]]) published[hash] = show;
  return submitted;
}

// The visibility a continuation of this input must carry. Anything unknown stays private.
// Continuation and recovery entries record theirs as `private: true|false`.
function visibilityOf(entry) {
  if (!entry || typeof entry.text !== 'string' || entry.source === 'consultation' || entry.private === true) return 'private';
  if (entry.private === false) return 'replies';
  const text = entry.text;
  if (text.startsWith('[wc:role]') || text.startsWith('[wc:from ') || text.startsWith(FOLLOW_PROMPT)) return 'private';
  // A continuation is only as public as what it continued, which its text does not say.
  if (text.startsWith('[wc:context switch]') || text === 'Continue.') return 'private';
  return 'replies';
}

// What the lead's transcript shows for the submission carrying `ref`. `replies` are the assistant
// messages between that input and the next one; `followed` says another input came after it, so
// a later reply cannot be attributed to this one.
function transcriptEvidence(cli, raw, { ref }) {
  const turns = [];
  if (connectors.manifest(cli)) connectors.hub(cli).parseChat(raw, { collectTurn: (turn) => turns.push(turn) });
  const first = `${FOLLOW_MARKER}ref: ${ref}`;
  const index = turns.findLastIndex((turn) => {
    const { trailer } = splitFollowTrailer(turn.human);
    return trailer === first || Boolean(trailer?.startsWith(`${first}\n`));
  });
  if (index < 0) return { seen: false, replies: [], tools: 0, followed: false };
  const { replies } = turns[index];
  return {
    seen: true,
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

function publicRecord(record) {
  if (!record || typeof record !== 'object' || !PRIVATE_KEYS.some((key) => Object.hasOwn(record, key))) return record;
  const copy = { ...record };
  for (const key of PRIVATE_KEYS) delete copy[key];
  return copy;
}

function publicEntries(entries) {
  return entries.filter((entry) => !internalEntry(entry)).map(publicRecord);
}

module.exports = {
  PRIVATE_KEYS, FOLLOW_MARKER, FOLLOW_PROMPT, appendTrailer, internalEntry, newToken, publicEntries,
  publicRecord, publicationKey, redactTokens, transcriptEvidence, visibilityOf,
};
