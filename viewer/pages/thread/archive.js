// Archive confirmations and requests
import { id, T, errorEl, chatEl, el, post } from './page.js';
import { data, sigs, thread, special, frozen, setData } from './thread-data.js';
import { compactLatest, withArchiveFloor, setCompactLatest } from './chat-view.js';
import { showError } from './layout.js';
import { setMenuOpen, writeMenuOpen } from './head-menu.js';
import { renderHead } from './head.js';
import { render, chatEtags, poll } from './refresh.js';

export let archiveAsk = false;
export function setArchiveAsk(value) { return archiveAsk = value; }
export let exportAsk = false;
export function setExportAsk(value) { return exportAsk = value; }
// The confirmed Archive request this tab has sent or will resend (same id on every retry), kept for a
// reload in this tab until the hub accepts or definitively refuses it.
const ARCHIVE_REQUEST_KEY = 'wheelchair.archiveConfirm:' + id;
const readArchiveRequest = () => {
  try { const v = JSON.parse(sessionStorage.getItem(ARCHIVE_REQUEST_KEY) || 'null'); return v && typeof v.confirmation_id === 'string' ? v : null; } catch (e) { return null; }
};
export let archiveRequest = readArchiveRequest();
export let archiveSending = false;   // a confirmed Archive POST is in flight (both surfaces share it)
export let archiveEpoch = 0;         // bumped on each accepted Archive; a read started before it is dropped
export let archiveFocusHead = false; // a merged-card confirmation moved to the header: focus its Confirm
export function setArchiveFocusHead(value) { return archiveFocusHead = value; }
export const mergedArchiveAsk = {};

const ARCHIVE_TITLES = { pending: 'Archive cleanup in progress', attention: 'Archive needs attention', complete: 'Archive complete' };
function archiveReasons(title, list) {
  if (!Array.isArray(list) || !list.length) return null;
  const box = el('div', 'archive-reasons');
  box.appendChild(el('div', 'archive-reasons-title', title));
  const ul = el('ul');
  for (const r of list) {
    if (!r || typeof r.message !== 'string') continue;
    const li = el('li', '', r.message);
    if (typeof r.location === 'string' && r.location) { li.appendChild(document.createTextNode(' ')); li.appendChild(el('code', '', r.location)); }
    ul.appendChild(li);
  }
  box.appendChild(ul);
  return ul.childNodes.length ? box : null;
}
// What the hub is doing after Archive was confirmed: waiting, needing you, or finished. No new confirmation is ever asked.
export function archiveStatusNode(t) {
  if (special(t)) return null;
  if (!t.archived) {
    if (!archiveBusy()) return null;
    const box = el('div', 'archive-status requested'); box.setAttribute('role', 'status');
    box.appendChild(el('div', 'archive-status-title', archiveSending ? 'Archiving\u2026' : 'Archive confirmed. Checking with the hub\u2026'));
    return box;
  }
  const s = t.archive_status;
  if (!s || typeof s !== 'object' || !ARCHIVE_TITLES[s.phase]) return null;
  const box = el('div', 'archive-status ' + s.phase); box.setAttribute('role', 'status');
  box.dataset.phase = s.phase;
  box.appendChild(el('div', 'archive-status-title', ARCHIVE_TITLES[s.phase]));
  for (const part of [archiveReasons('Waiting on', s.pending), archiveReasons('Needs attention', s.attention)]) if (part) box.appendChild(part);
  const at = s.last_confirmed ? new Date(s.last_confirmed) : null;
  if (at && !Number.isNaN(at.getTime())) box.appendChild(el('div', 'dim archive-confirmed-at', 'Last confirmed ' + at.toLocaleString()));
  return box;
}

// ---- confirmed Archive: one request shared by the header and the merged card ----
export const archiveBusy = () => archiveSending || Boolean(archiveRequest);
function saveArchiveRequest(request) {
  archiveRequest = request;
  try { if (request) sessionStorage.setItem(ARCHIVE_REQUEST_KEY, JSON.stringify(request)); else sessionStorage.removeItem(ARCHIVE_REQUEST_KEY); } catch (e) { /* kept for this page load only */ }
}
function newConfirmationId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
  return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
}
function archiveWarnings() {
  const w = data && thread().archive_warnings;
  return Array.isArray(w) ? w.filter((x) => typeof x === 'string' && x.trim()) : [];
}
// The hub's known consequences, shown identically in both confirmations.
export function archiveWarningsNode() {
  const list = archiveWarnings();
  if (!list.length) return null;
  const box = el('ul', 'archive-warnings');
  box.setAttribute('aria-label', 'What Archive will affect');
  for (const text of list) box.appendChild(el('li', '', text));
  return box;
}
// A refusal is final (clear the request); a lost reply, a timeout or a server error is not (resend the same id).
const archiveRefused = (e) => e.definitive === true || (typeof e.status === 'number' && e.status < 500 && ![408, 425, 429].includes(e.status));
// A success reply proves nothing unless it is a complete receipt for the exact incarnation that was sent. A reply that is
// malformed, cut short or names another incarnation is a lost reply: the same confirmation id is sent again.
const archiveReceipt = (out, request) => Boolean(out && typeof out.operation_id === 'string' && out.operation_id
  && typeof out.archived_at === 'string' && out.archived_at
  && out.status && typeof out.status === 'object' && ['pending', 'attention', 'complete'].includes(out.status.phase)
  && Number.isInteger(out.status.revision)
  && (out.status.pending === undefined || Array.isArray(out.status.pending))
  && (out.status.attention === undefined || Array.isArray(out.status.attention))
  && (out.incarnation ?? null) === (request.incarnation ?? null));
// What Archive does, said so it stays true when a checkout is kept (the hub's own warnings follow it).
export const ARCHIVE_NOTE = 'Stops its sessions and preserves its work. A checkout that cannot be removed safely is kept.';
function redrawArchive() {
  if (!data) return;
  sigs.head = null; renderHead(); sigs.chat = null; render();
}
export async function doArchive() {
  if (archiveSending || !data || thread().archived) return;
  if (!archiveRequest) saveArchiveRequest({ confirmation_id: newConfirmationId(), incarnation: thread().archive_incarnation ?? null, at: Date.now() });
  await sendArchive(archiveRequest);
}
export async function sendArchive(request) {
  if (archiveSending || !request) return;
  archiveSending = true; archiveAsk = false; exportAsk = false;
  for (const key of Object.keys(mergedArchiveAsk)) delete mergedArchiveAsk[key];
  redrawArchive();
  let accepted = null;
  try {
    const out = await post(T + '/archive-confirmed', { confirmation_id: request.confirmation_id, incarnation: request.incarnation });
    if (!archiveReceipt(out, request)) { const bad = new Error('the hub did not answer with a complete Archive receipt for this thread'); bad.unverified = true; throw bad; }
    accepted = out;
  } catch (e) {
    if (archiveRefused(e)) {
      saveArchiveRequest(null);
      const old = e.status === 404 || e.status === 405 ? ' This hub may be too old for confirmed Archive; update it first.' : '';
      setMenuOpen(false); showError('Archive failed: ' + e.message + old); errorEl.scrollIntoView({ block: 'nearest' });
    } else {
      showError(e.unverified ? 'The hub\u2019s Archive reply could not be verified. Checking again\u2026' : 'Archive may not have reached the hub. Checking again…');
    }
  } finally { archiveSending = false; }
  if (accepted) { await acceptArchive(accepted, request); return; }
  redrawArchive();
}
// The receipt is a local floor for this incarnation until a fresh read shows the same or newer state.
async function acceptArchive(out, request) {
  archiveEpoch++;
  saveArchiveRequest(null);
  window.WCArchiveFloor?.set(id, { incarnation: request.incarnation, receipt_incarnation: out.incarnation ?? request.incarnation, archived_at: out.archived_at, status: out.status });
  delete chatEtags[id];
  try {
    const cached = JSON.parse(sessionStorage.getItem('wheelchair.threadList') || 'null');
    if (cached && Array.isArray(cached.threads)) { cached.threads = window.WCArchiveFloor ? window.WCArchiveFloor.applyList(cached.threads, undefined, undefined, false) : cached.threads; sessionStorage.setItem('wheelchair.threadList', JSON.stringify(cached)); }
  } catch (e) { /* the list refetches */ }
  window.dispatchEvent(new Event('wc-threads-refresh'));
  writeMenuOpen(false); archiveAsk = false; exportAsk = false;
  if (data) { setData(withArchiveFloor(data)); if (compactLatest) setCompactLatest(withArchiveFloor(compactLatest)); }
  showError('');
  redrawArchive();
  await poll(true);
}
// After a read: drop a request the hub already has or that belongs to an older incarnation; otherwise resend it.
export function reconcileArchiveRequest() {
  if (!archiveRequest || archiveSending || !data) return null;
  const t = thread();
  const stale = t.archived || (t.archive_incarnation !== undefined && t.archive_incarnation !== null && archiveRequest.incarnation !== null && t.archive_incarnation !== archiveRequest.incarnation);
  if (stale) { saveArchiveRequest(null); return 'clear'; }
  return 'retry';
}
// The merged card went away (answered, retracted, handed off) while its confirmation was open: keep the
// one tap left in the header, and keep keyboard focus if it was in that card.
export function moveMergedConfirmToHeader() {
  if (!data) return;
  for (const cardId of Object.keys(mergedArchiveAsk)) {
    const card = data.cards.find((c) => c.id === cardId);
    if (card && card.kind === 'merged' && !card.answered && !card.retracted_at && !thread().archived && !frozen()) continue;
    const node = chatEl.querySelector('[data-key="card:' + CSS.escape(cardId) + '"]');
    if (node && node.contains(document.activeElement)) archiveFocusHead = true;
    delete mergedArchiveAsk[cardId];
    if (!thread().archived && !archiveBusy() && !special(thread())) { archiveAsk = true; setMenuOpen(true); sigs.head = null; }
  }
}
