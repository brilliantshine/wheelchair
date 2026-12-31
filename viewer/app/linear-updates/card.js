'use strict';

const { containsCredential } = require('../../pages/credential-guard');
const { appError } = require('../state');
const { Store, updatesOf, emptyPart } = require('../linear-board/store');
const { number } = require('../rounds');
const { scope, ensureRun, entryKey } = require('./runs');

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
async function clearBlocked(hub, id) {
  try { await hub.linearUpdates.clearBlocked(await hub.threadSnapshot(id)); }
  catch { console.error('Linear updates: clearing blocked failed'); }
}

module.exports = { accept, clearBlocked };
