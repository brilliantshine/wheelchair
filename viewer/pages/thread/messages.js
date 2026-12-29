// Pending, send now, take back
import { T, $, msgEl, post } from './page.js';
import { data, sigs, thread, special, waitingEntries, leadSession, sinceImport } from './thread-data.js';
import { showError } from './layout.js';
import { writeDraft, sizeMsg, attachments, saveDraftFiles, renderAttachments } from './composer.js';
import { syncComposerGuard, plStore, plSnap, newEntryId, applyPlSnapshot, acknowledgePlTakeBack } from './drafts.js';
import { refreshPendingBubbles, splitAttached } from './waiting-bubbles.js';
import { chatRenderSeq } from './chat.js';
import { render, poll } from './refresh.js';

export let pending = [];          // messages posted but not yet seen in the transcript
export function setPending(value) { return pending = value; }
export let startError = '';       // why a project lead did not start for a message that is now queued
export function setStartError(value) { return startError = value; }
export const takingBack = {};
const restoredTakeBacks = new Set();
export const pendingRecoveries = new Map();
export const sendingNow = {};     // queued message `at` -> true while its Send now call runs

// Collin's own message to the lead: the composer's path, shared by the composer and spot comments.
// Sends it, then shows the pending bubble; the caller refreshes the chat.
export async function sendAsUser(message, attachmentRefs, pendingAttachments) {
  const seen = humanCount(message);   // counted before sending: the reply may lag the transcript
  const payload = attachmentRefs && attachmentRefs.length
    ? { text: message, attachment_refs: attachmentRefs }
    : { text: message };
  const out = await window.wcSendMessage(post, T + '/messages', payload, 'thread');
  const receiptText = out && typeof out.original_text === 'string'
    ? out.original_text
    : (out && typeof out.text === 'string' ? out.text : null);
  pending.push({
    text: message,
    seen,
    id: out && out.id || null,
    at: out && out.at || null,
    ...(receiptText !== null ? { receiptText } : {}),
    ...(pendingAttachments && pendingAttachments.length ? { attachments: pendingAttachments } : {}),
  });
  // A project lead's message is queued even when starting its lead failed: never resent.
  startError = out.start_error || '';
  sigs.dead = null;
}

export function pendingText(text, literal = false) {
  const by = literal ? null : text.startsWith('[wc:project-lead] ') ? 'project-lead' : text.startsWith('[wc:assistant] ') ? 'assistant' : null;
  const prefix = by === 'project-lead' ? '[wc:project-lead] ' : by === 'assistant' ? '[wc:assistant] ' : '';
  const plain = by ? text.slice(prefix.length) : text;
  const match = by && /^\[card [^\]]+\] (.*)$/s.exec(plain);
  if (!match) return { text: plain, by, card: false };
  const action = /^(?:sudo ran:|ran: exit)/.test(match[1]) ? match[1].split('\n', 1)[0] : match[1]
    .replace(/^picked:\s*/i, 'Picked ').replace(/^removed:\s*/i, 'Removed ').replace(/^talk about:\s*/i, 'Talk about: ');
  if (!action) return { text: plain, by, card: false };
  const label = by === 'project-lead' ? 'Your project lead: ' : 'Your assistant: ';
  return { text: label + action, by, card: true };
}

function humanMatchesText(item, target) {
  if (!item || item.type !== 'human' || item.card) return false;
  if (typeof item.original_text === 'string') return item.original_text === target;
  if (item.text === target) return true;
  return Boolean(thread().project_lead && target !== target.trim() && item.text === target.trim());
}

export function findWaitingIndex(p, left) {
  let at = left.findIndex((q) => p.id && q.id && q.id === p.id);
  if (at < 0) at = left.findIndex((q) => (!p.id || !q.id) && p.at && q.at && q.at === p.at);
  if (at < 0) at = left.findIndex((q) => (!p.id || !q.id) && (!p.at || !q.at) && (
    typeof q.original_text === 'string'
      ? q.original_text === p.text
      : (q.text === p.text || (p.receiptText != null && q.text === p.receiptText) || (thread().project_lead && p.text !== p.text.trim() && q.text === p.text.trim()))
  ));
  return at;
}

export const matchedLegacyRows = new Set();
export function reconcilePending(items = data.items.filter((i) => sinceImport(i.at))) {
  if (!pending.length) return;
  const delivered = new Set(data.delivered || []), deliveredAt = new Set(data.delivered_at || []);
  for (const item of items) if (item.type === 'human' && item.queue_id) delivered.add(item.queue_id);
  if (data._rows) {
    const queued = waitingEntries();
    pending = pending.filter((p) => {
      if (p.sending) return true;
      if (p.id) return !delivered.has(p.id);
      if (deliveredAt.has(p.at)) return false;
      const submitted = Date.parse(p.at);
      if (!Number.isFinite(submitted) || findWaitingIndex(p, queued) !== -1) return true;
      // Legacy queue items may have only a submission timestamp. Require an
      // unclaimed occurrence at or after that time, never an earlier equal bubble.
      const text = pendingText(p.text, Boolean(thread().project_lead)).text;
      const match = data._rows.find(({ key, item }) => humanMatchesText(item, text) &&
        Date.parse(item.at) >= submitted && !matchedLegacyRows.has(key));
      if (!match) return true;
      matchedLegacyRows.add(match.key);
      return false;
    });
    // Older delivery results without queue IDs use their recorded submission
    // time. Only messages without either identifier need the text fallback.
    if (pending.every((p) => p.id || p.at)) return;
  }
  // A pending bubble goes once the transcript has more of its words than just before it was
  // sent, so an earlier message with the same words never stands in for it. In-flight
  // send-now requests and messages still in the server queue cannot claim a transcript
  // occurrence; when one eligible entry claims an occurrence, every remaining entry with the
  // same words counts that occurrence as already seen.
  const countMatches = (key) => items.filter((i) => humanMatchesText(i, key)).length;
  const left = waitingEntries().filter((q) => q.source === 'user');
  const inWaiting = new Set();
  for (const p of pending) {
    if (p.sent) continue;
    const at = findWaitingIndex(p, left);
    if (at >= 0) { left.splice(at, 1); inWaiting.add(p); }
  }
  const claimed = new Set();
  for (const p of pending) {
    if (data._rows && (p.id || p.at)) continue;
    if (p.sending || (!p.sent && inWaiting.has(p))) continue;
    if (p.id && delivered.has(p.id)) { claimed.add(p); continue; }
    if (p.at && deliveredAt.has(p.at)) { claimed.add(p); continue; }
    const key = pendingText(p.text, Boolean(thread().project_lead)).text;
    if (countMatches(key) <= (p.seen || 0)) continue;
    const claimPos = (p.seen || 0) + 1;
    claimed.add(p);
    for (const other of pending) {
      if (other !== p && !claimed.has(other) && pendingText(other.text, Boolean(thread().project_lead)).text === key && claimPos > (other.seen || 0)) {
        other.seen = (other.seen || 0) + 1;
      }
    }
  }
  pending = pending.filter((p) => {
    if (claimed.has(p)) return false;
    if (!p.sending && inWaiting.has(p)) {
      const key = pendingText(p.text, Boolean(thread().project_lead)).text;
      p.seen = Math.max(p.seen || 0, countMatches(key));
    }
    return true;
  });
}

// How many times the transcript (since any import) already shows these words from the user.
function humanCount(text) {
  const target = pendingText(text, Boolean(thread().project_lead)).text;
  return data.items.filter((i) => sinceImport(i.at) && humanMatchesText(i, target)).length;
}

// Hand one queued message to the lead mid-turn instead of waiting for the turn to end.
export async function sendNow(at) {
  const lead = leadSession();
  const item = ((lead && lead.queue) || []).find((q) => q.source === 'user' && q.at === at);
  const seen = item ? humanCount(item.text) : 0;   // counted before sending: the reply may lag the transcript
  let target = item && (
    pending.find((p) => !p.sent && !p.sending && item.id && p.id === item.id)
    || pending.find((p) => !p.sent && !p.sending && (!item.id || !p.id) && item.at && p.at === item.at)
    || pending.find((p) => !p.sent && !p.sending && (!item.id || !p.id) && (!item.at || !p.at) && p.text === item.text)
  );
  let created = false;
  if (item && !target) {
    target = { text: item.text, seen, id: item.id || null, at: item.at || null, sent: false };
    pending.push(target);
    created = true;
  }
  if (target) target.sending = true;
  sendingNow[at] = true; sigs.chat = null; render();
  try {
    const out = await post(T + '/send-now', { at });
    if (target) target.sending = false;
    // Not handed over: it stays first in the queue and goes when the turn ends.
    if (!out || !out.sent) {
      if (created) { const idx = pending.indexOf(target); if (idx >= 0) pending.splice(idx, 1); }
      showError('Could not send it now; it will go when the lead finishes its turn.');
      return;
    }
    showError('');
    // Keep its bubble, marked sent, until the transcript shows it. If a poll already
    // applied this message to the transcript while the POST was in flight, target is
    // reconciled out of pending here and must not be re-added.
    if (target) target.sent = true;
    reconcilePending();
  }
  catch (e) {
    if (target) target.sending = false;
    if (created) { const idx = pending.indexOf(target); if (idx >= 0) pending.splice(idx, 1); }
    showError('Could not send it now: ' + e.message);
  }
  finally {
    if (target) target.sending = false;
    delete sendingNow[at];
    const before = chatRenderSeq;
    await poll();
    if (chatRenderSeq === before) {
      reconcilePending();
      refreshPendingBubbles();
    }
  }
}

export function showTakeBackNote(msg) {
  const note = $('take-back-note'); note.hidden = !msg;
  $('take-back-note-text').textContent = msg;
}
export function removePending(q) {
  const index = pending.findIndex((p) => !p.sent && (q.id ? p.id === q.id : p.text === q.text));
  if (index >= 0) pending.splice(index, 1);
}
export function restoreTakenBack(rawText, key) {
  if (key && restoredTakeBacks.has(key)) return;
  if (key) restoredTakeBacks.add(key);
  const { text, files } = special(thread()) ? { text: rawText, files: [] } : splitAttached(rawText);
  const baseDraft = msgEl.value;
  const nextDraft = !baseDraft.trim() ? text : text ? baseDraft.replace(/\s+$/, '') + '\n\n' + text : baseDraft;
  msgEl.value = nextDraft;
  sizeMsg();
  if (!syncComposerGuard()) writeDraft(nextDraft);
  if (!special(thread()) && files.length) {
    for (const path of files) {
      if (attachments.some((a) => a.uploaded && a.path === path)) continue;
      const file = path.split('/').pop();
      attachments.push({ uploaded: true, path, file, name: file.replace(/^[0-9]+-/, '') });
    }
    saveDraftFiles(); renderAttachments();
  }
  if (!msgEl.disabled) msgEl.focus();
}
export async function takeBack(q) {
  const key = q.id || q.at;
  if (data && thread().project_lead && q.id && plStore) {
    showTakeBackNote('');
    takingBack[key] = true; sigs.chat = null; render();
    let errStatus = undefined, errMsg = '', dispositionNote = '', succeeded = false;
    try {
      const store = plStore;
      const pendingSnap = await store.pending(q.id);
      if (plStore !== store) return;
      applyPlSnapshot(pendingSnap);
      const out = await post(T + '/take-back', { id: q.id });
      if (plStore !== store) return;
      if (out && out.taken_back) {
        succeeded = true;
        const entries = (Array.isArray(out.attachments) ? out.attachments : []).map((a) => ({
          id: newEntryId(),
          ref: { ref: a.ref, file: a.file, name: a.name || a.file, path: a.path },
        }));
        const snap = await store.restore(q.id, out.text || '', entries);
        if (plStore !== store) return;
        applyPlSnapshot(snap);
        removePending(q);
        await acknowledgePlTakeBack(q.id);
        if (!msgEl.disabled) msgEl.focus();
      } else if (out && ['already_taken_back', 'delivered', 'missing'].includes(out.disposition)) {
        const snap = await store.abandon(q.id);
        applyPlSnapshot(snap);
        dispositionNote = out.disposition === 'delivered' ? 'That message was already sent to the lead.' : out.disposition === 'already_taken_back' ? 'That message was already taken back.' : 'No recoverable take-back was found.';
      }
    } catch (e) {
      errStatus = e.status; errMsg = e.message;
    } finally {
      delete takingBack[key]; sigs.chat = null;
      const refreshed = await poll(true);
      if (!succeeded && !plSnap?.restored?.[q.id]) {
        if (dispositionNote) {
          showTakeBackNote(dispositionNote);
        } else if (errStatus !== undefined && errStatus < 500) {
          showTakeBackNote('Could not take it back: ' + errMsg);
        } else if (!refreshed) {
          showTakeBackNote('Connection dropped while taking back — checking status…');
        } else if (plSnap?.pending?.includes(q.id)) {
          showTakeBackNote('Still checking whether that message was taken back…');
        }
      }
      render();
    }
    return;
  }
  showTakeBackNote(''); pendingRecoveries.delete(key);
  takingBack[key] = true; sigs.chat = null; render();
  let errStatus = undefined, errMsg = '', succeeded = false;
  try {
    const out = await post(T + '/take-back', { ...(q.id ? { id: q.id } : {}), at: q.at });
    if (out && out.taken_back) {
      succeeded = true; removePending(q); restoreTakenBack(out.text || q.text, key);
    } else pendingRecoveries.set(key, { id: q.id || null, at: q.at, text: q.text });
  } catch (e) {
    errStatus = e.status; errMsg = e.message;
    if (errStatus === undefined) pendingRecoveries.set(key, { id: q.id || null, at: q.at, text: q.text });
  } finally {
    delete takingBack[key]; sigs.chat = null;
    const refreshed = await poll(true);
    if (!succeeded && !restoredTakeBacks.has(key)) {
      if (errStatus === 404) {
        const matched = (data && data.taken_back || []).some((tb) => q.id ? tb.id === q.id : tb.at === q.at);
        showTakeBackNote(matched ? 'That message was already taken back.' : 'That message was already sent to the lead.');
      } else if (errStatus !== undefined) showTakeBackNote('Could not take it back: ' + errMsg);
      else if (!refreshed) showTakeBackNote('Connection dropped while taking back — checking status…');
      else if (pendingRecoveries.has(key)) showTakeBackNote('Still checking whether that message was taken back…');
    }
    render();
  }
}

export function startTakeBackNote() {
  $('take-back-dismiss').addEventListener('click', () => showTakeBackNote(''));
}
