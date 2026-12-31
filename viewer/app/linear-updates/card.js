'use strict';

const { containsCredential } = require('../../pages/credential-guard');
const { appError, refusal } = require('../state');
const { special } = require('../assistant');
const ASSISTANT_REFUSED_CARDS = new Set(['title', 'artifact', 'diagram', 'offer', 'idea', 'deferred', 'approval', 'progress', 'done', 'package_done', 'check', 'stub', 'sudo', 'command', 'reach', 'private_secret', 'disposition', 'issue']);
const PROJECT_LEAD_CARDS = new Set(['question', 'needs', 'resolve', 'retract', 'file', 'image']);

const { Store, updatesOf, emptyPart } = require('../linear-board/store');
const { number } = require('../rounds');
const { scope, ensureRun, entryKey } = require('./runs');

function refuseSpecial(thread, kind) {
  if (!special(thread)) return;
  const refused = thread.project_lead ? !PROJECT_LEAD_CARDS.has(kind) : ASSISTANT_REFUSED_CARDS.has(kind);
  if (refused) throw (kind === 'done' ? appError : refusal)(422, `${thread.project_lead ? 'a project lead' : 'the assistant'} doesn't post ${kind}`);
}

function check(card, thread) {
  const texts = [card.title, card.description, card.summary, card.blocked,
    ...(card.parts || []).flatMap(part => [part.title, part.description])];
  if (texts.some(containsCredential)) throw appError(422, 'issue text contains a credential');
  if (card.parts && !thread.package) throw appError(422, 'only a coordinator may provide parts');
  if (card.parts?.some(part => !thread.package.items.some(item => item.id === part.item))) {
    throw appError(422, 'part is not in the saved roadmap');
  }
}

async function accept(hub, thread, card) {
  if (!thread.project) return { ok: true, linear: 'off' };
  const board = hub.linearBoard;
  const key = await entryKey(hub, thread);
  if (!key) return { ok: true, linear: 'off' };
  let receipt;
  await board.store.change(key, draft => {
    const decision = scope(draft, thread);
    if (decision !== 'saved') { receipt = decision; return Store.NO_CHANGE; }
    const existing = draft.updates?.runs?.[thread.id]?.[number(thread)];
    if (existing?.unlinked && !draft.links[thread.id]) { receipt = 'unlinked'; return Store.NO_CHANGE; }
    check(card, thread);
    const run = ensureRun(draft, thread);
    for (const field of ['title', 'description']) if (card[field] !== undefined) {
      if (run.text[field] !== card[field]) run.create_refused = false;
      run.text[field] = card[field];
    }
    for (const field of ['summary', 'blocked']) if (card[field] !== undefined) run[field] = card[field];
    for (const part of card.parts || []) {
      const records = updatesOf(draft).parts[thread.id] ||= {};
      const record = records[part.item] ||= emptyPart();
      for (const field of ['title', 'description']) if (part[field] !== undefined) {
        if (record.text[field] !== part[field]) record.create_refused = false;
        record.text[field] = part[field];
      }
    }
    receipt = 'saved';
  });
  if (receipt === 'saved') hub.linearUpdates?.soon(thread.id);
  return { ok: true, linear: receipt };
}
// Match complete row occurrences, excluding a shorter row embedded in another row.
function summaryHasRow(summary, text, rows) {
  if (typeof summary !== 'string') return false;
  for (let pos = summary.indexOf(text); pos !== -1; pos = summary.indexOf(text, pos + 1)) {
    const end = pos + text.length;
    if ((pos && /[\p{L}\p{N}]/u.test(summary[pos - 1]) && /[\p{L}\p{N}]/u.test(text[0]))
      || (end < summary.length && /[\p{L}\p{N}]/u.test(summary[end]) && /[\p{L}\p{N}]/u.test(text[text.length - 1]))) continue;
    const embedded = rows.some(row => row !== text && row.includes(text) && (() => {
      for (let at = summary.indexOf(row); at !== -1; at = summary.indexOf(row, at + 1)) {
        if (at <= pos && at + row.length >= end) return true;
      }
      return false;
    })());
    if (!embedded) return true;
  }
  return false;
}

// Build the trusted notification index lazily and at most once per card admission.
function legacyDoneRowLookup(thread) {
  let notices;
  return (done, text) => {
    if (done.answered && done.answered_action === 'start-thread' && done.answered_value === text && !done.answered_by) return true;
    if (!notices) {
      notices = new Set();
      const collect = item => {
        if (item.source !== 'card' || typeof item.text !== 'string') return;
        const match = /^(?:\[wc:(?:assistant|project-lead)\] )?\[card ([^\]]+)\] start thread about: ([\s\S]*)$/.exec(item.text);
        if (match) notices.add(JSON.stringify([match[1], match[2]]));
      };
      for (const item of thread.sent || []) collect(item);
      for (const queue of Object.values(thread.queues || {})) for (const item of queue) collect(item);
      for (const session of thread.sessions || []) for (const item of session.queue || []) collect(item);
    }
    return notices.has(JSON.stringify([done.id, text]));
  };
}
function doneRowPress(thread, done, text, legacyPress) {
  if (!done || (!done.can_do?.includes(text) && !done.left_as_is?.includes(text))) return null;
  const saved = thread._done_row_presses?.find(item => item.card === done.id && item.text === text);
  if (saved && !saved.legacy) return saved.used ? null : saved;
  if (saved?.used || (!saved && !legacyPress(done, text))) return null;
  const doneIndex = thread.cards.indexOf(done);
  // Only an older press makes an ambiguous child summary evidence of replay.
  const existing = thread.cards.slice(doneIndex + 1).some(card =>
    card.kind === 'stub' && card.thread_id && !card.adds_to
    && summaryHasRow(card.summary, text, [...(done.can_do || []), ...(done.left_as_is || [])]));
  if (existing) return null;
  if (saved) return saved.used ? null : saved;
  return { card: done.id, text, legacy: true };
}

async function clearBlocked(hub, id) {
  try { await hub.linearUpdates.clearBlocked(await hub.threadSnapshot(id)); }
  catch { console.error('Linear updates: clearing blocked failed'); }
}

module.exports = { accept, clearBlocked, legacyDoneRowLookup, doneRowPress, refuseSpecial };
