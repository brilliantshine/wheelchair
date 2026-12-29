// Files panel, file links, Your copy
import { id, T, $, filesEl, filesPanel, filesSheet, filesClose, asidePanel, shellEl, el, button, wideScreen } from './page.js';
import { data, sigs, thread, special, isMulti, projectName, isArtifact, sinceImport } from './thread-data.js';
import { menuOpen, focusHead, setMenuOpen, menuDot } from './head-menu.js';
import { TRY_MULTI, renderHead } from './head.js';
import { roundFolds, roundName } from './cards-progress.js';
import { popupClick } from './mockup-overlay.js';

// The phone's Files action keeps its state when the menu is redrawn.
export const filesToggle = button('Files', 'btn small');

// ---- "Your copy": this thread's work in Collin's own checkout of the folder ----
// Fetched on load, after each action and on its own button; never on the page's poll timer.
// While a switch runs it re-reads every 3 seconds on a timer of its own.
// It lives with the files: last in the right column on a wide screen, last in the Files panel on a phone.
// It shows only when there is something to try or something to look at, never on a thread with nothing new.
const copyEl = el('section', 'files-section copy-panel');
export const copy = { status: null, error: '', ask: null, sending: false, waiting: false, loading: false, started: false, timer: null, seq: 0, touched: false, lastCard: null };
const plural = (list, total) => {
  const ul = el('ul', 'copy-files');
  for (const f of list) ul.appendChild(el('li', '', f));
  if (total > list.length) ul.appendChild(el('li', 'dim', 'and ' + (total - list.length) + ' more'));
  return ul;
};
const canFinish = (S) => ['interrupted', 'half'].includes(S.state) && !S.unrecoverable && !S.refused && !S.index_lock;
function copyLines(S) {
  const out = [];
  const title = S.active_thread_title || 'another thread';
  const line = (text, cls) => out.push(el('p', cls || '', text));
  if (S.state === 'mismatch') line('This folder is no longer the copy that was switched.');
  else if (S.state === 'busy') line('A switch is running.');
  else if (S.state === 'interrupted' || S.state === 'half') {
    line(S.state === 'half' ? 'A switch stopped partway.' : 'A switch was interrupted.');
    if (S.files && S.files.length) out.push(plural(S.files, S.files_count || S.files.length));
    if (S.earlier_branch) line('Your copy was on ' + S.earlier_branch + ' before trying.');
    line(canFinish(S) ? 'Press Finish to recover your copy, or check it at your computer and press Done.' : 'Check your copy at your computer, then press Done.');
  }
  else if (S.state === 'unexpected') {
    line('Your copy is in an unexpected state.');
    if (S.head) line('Git sees HEAD at ' + (S.head.branch || S.head.sha) + (S.head.branch && S.head.sha ? ' (' + S.head.sha + ')' : '') + '.');
  }
  else if (S.state === 'stale') line('You switched your copy by hand.');
  else if (S.state === 'moved') line('Your copy moved since you tried ' + title + '.');
  else if (S.state === 'trying-this') line("Your copy is showing this thread's merged work as of " + String(S.active_commit || '').slice(0, 7) + '.');
  else if (S.state === 'trying-other') line('Your copy is showing another thread: ' + (S.active_thread_title || 'another thread') + '.');
  if (S.index_lock) line((S.state === 'interrupted' ? 'Git left a lock file: ' : 'A lock file exists: ') + S.index_lock + '. At your computer, check no git is running, then delete it.');
  if (S.refused && S.state !== 'mismatch') line(S.refused);
  if (S.last) {
    const L = S.last;
    if (!canFinish(S) && (['interrupted', 'half-switched'].includes(L.outcome) || (L.reason || '').includes('Press Finish'))) {
      line('A switch was interrupted.', 'copy-note');
    } else if (L.op === 'recover' && ['success', 'warning'].includes(L.outcome)) {
      line(L.reason || 'Finished recovering your copy.', L.outcome === 'warning' ? 'copy-note' : '');
    } else if (L.outcome === 'success' || L.outcome === 'warning') {
      // The page words what happened itself; the machine's success reason is not shown.
      const first = L.op === 'back' ? 'Switched your copy back.'
        : (L.thread_id === id ? 'Switched your copy to this thread.' : 'Switched your copy to another thread.');
      line(L.outcome === 'warning' ? first + ' ' + L.reason : first, L.outcome === 'success' ? '' : 'copy-note');
    } else {
      if (L.reason) line(L.reason, 'copy-note');
    }
    if (L.backed_up) {
      const n = L.backed_up.files_count ?? (L.backed_up.files || []).length;
      line('Backed up ' + n + (n === 1 ? ' file' : ' files') + (L.backed_up.label ? ' (saved as ' + L.backed_up.label + ')' : '') + '.');
    }
    if (L.files && L.files.length) out.push(plural(L.files, L.files_count || L.files.length));
    if (L.appeared && L.appeared.length) { line('These files appeared after switching back:'); out.push(plural(L.appeared, L.appeared_count || L.appeared.length)); }
  }
  return out;
}
// Something in the panel needs Collin to look at it.
function copyNeedsYou() {
  const S = copy.status;
  return !!S && (['mismatch', 'interrupted', 'half', 'unexpected', 'error', 'stale'].includes(S.state) || !!S.index_lock);
}
function copyShown() {
  const S = copy.status; const t = thread();
  // Shown disabled with its reason; on a phone only where the Files panel already is.
  if (isMulti(t)) return !t.archived && (wideScreen.matches || filesCount() > 0);
  if (!S) return !!copy.error;
  // After a switch from this page, keep showing what happened until the page is reloaded.
  if (copy.touched || copy.sending || copy.waiting || copy.ask || copy.error) return true;
  if (S.state !== 'none' || copyNeedsYou() || (S.kept && S.kept.length)) return true;
  return !!S.target_available && !S.nothing_new && !S.refused && !t.archived;
}
// Put the panel in the files container for this screen size, or take it out; then size the Files controls.
function mountCopy() {
  const into = wideScreen.matches ? filesEl : filesPanel;
  if (copyShown()) { if (copyEl.parentNode !== into || into.lastChild !== copyEl) into.appendChild(copyEl); }
  else copyEl.remove();
  filesEl.hidden = !filesEl.children.length;
  const n = filesCount(); const phoneCopy = copyEl.parentNode === filesPanel;
  const empty = n === 0 && !phoneCopy;
  const needs = phoneCopy && copyNeedsYou();
  filesToggle.hidden = empty || special(thread());
  filesToggle.textContent = 'Files';
  filesToggle.classList.toggle('needs-you', needs);
  if (needs) {
    filesToggle.appendChild(menuDot());
    filesToggle.setAttribute('aria-label', 'Files \u00b7 Your copy needs you');
    filesToggle.title = 'Your copy needs you';
  } else { filesToggle.removeAttribute('aria-label'); filesToggle.removeAttribute('title'); }
  if (empty) setPanel(false);
}
export function renderCopy() {
  if (data) keepSheetFocus(drawCopy);
}
function drawCopy() {
  const t = thread(); const S = copy.status;
  if (t.archived && copy.ask && copy.ask.type === 'try') copy.ask = null;
  if (S && copy.ask && ((copy.ask.state && copy.ask.state !== S.state) || !(copy.ask.type === 'try' ? (copy.ask.newest ? S.newest && !S.refused && !t.archived && S.state !== 'error' : S.target_available && !S.refused && !t.archived && ['none', 'moved', 'trying-other'].includes(S.state)) : copy.ask.type === 'back' ? ['moved', 'trying-this', 'trying-other'].includes(S.state) : copy.ask.type === 'recover' ? canFinish(S) : copy.ask.type === 'dismiss' ? ['mismatch', 'stale', 'interrupted', 'half', 'unexpected'].includes(S.state) : copy.ask.type === 'forget' && S.state !== 'error' && !!(S.kept && S.kept.some(k => k.ref === copy.ask.ref))))) copy.ask = null;
  mountCopy();
  copyEl.textContent = '';
  if (special(t)) { copyEl.hidden = true; return; }
  if (isMulti(t)) {
    copyEl.hidden = false;
    const title = el('div', 'copy-head');
    title.appendChild(el('h3', '', 'Your copy'));
    copyEl.appendChild(title);
    copyEl.appendChild(el('p', 'dim copy-where', projectName(t) + ' · ' + t.machine));
    const actions = el('div', 'actions');
    const tryButton = button('Try it in my copy', 'small', () => {}, true);
    tryButton.title = TRY_MULTI;
    actions.appendChild(tryButton);
    copyEl.append(actions, el('p', 'dim copy-reason', TRY_MULTI));
    return;
  }
  const head = el('div', 'copy-head');
  head.appendChild(el('h3', '', 'Your copy'));
  head.appendChild(copyButton('refresh', 'Refresh', 'small', () => copyLoad(), copy.loading || copy.sending));
  copyEl.appendChild(head);
  copyEl.appendChild(el('p', 'dim copy-where', t.project + ' · ' + t.machine));
  if (!S) copyEl.appendChild(el('p', 'dim', copy.loading ? 'Loading…' : ''));
  else {
    for (const n of copyLines(S)) copyEl.appendChild(n);
  }
  const lock = copy.sending || copy.waiting || (S && S.state === 'busy');
  if (copy.sending || copy.waiting) copyEl.appendChild(el('p', 'copy-working', 'Switching…'));
  if (S && !copy.ask) {
    const actions = el('div', 'actions');
    const st = S.state;
    const tryOk = S.target_available && !S.refused && !t.archived && ['none', 'moved', 'trying-other'].includes(st);
    if (tryOk) actions.appendChild(copyButton('try', 'Try it in my copy', 'primary small', () => { copy.ask = { type: 'try', state: st }; renderCopy(); }, lock));
    if (S.newest && !S.refused && !t.archived && st !== 'error') actions.appendChild(copyButton('newest', 'Get newest', 'primary small', () => { copy.ask = { type: 'try', newest: true, state: st }; renderCopy(); }, lock));
    if (['moved', 'trying-this', 'trying-other'].includes(st)) actions.appendChild(copyButton('back', 'Switch back', 'small', () => { copy.ask = { type: 'back', version: S.version, state: st }; renderCopy(); }, lock));
    if (st === 'mismatch' || st === 'stale') actions.appendChild(copyButton('dismiss', 'Dismiss', 'small', () => { copy.ask = { type: 'dismiss', version: S.version, state: st }; renderCopy(); }, lock));
    if (canFinish(S)) actions.appendChild(copyButton('recover', 'Finish', 'small', () => { copy.ask = { type: 'recover', version: S.version, state: st }; renderCopy(); }, lock));
    if (['interrupted', 'half', 'unexpected'].includes(st)) actions.appendChild(copyButton('done', 'Done', 'primary small', () => { copy.ask = { type: 'dismiss', version: S.version, state: st }; renderCopy(); }, lock));
    if (actions.children.length) copyEl.appendChild(actions);
  }
  if (S && copy.ask && copy.ask.type !== 'forget') {
    const box = el('div', 'copy-ask'); const a = copy.ask;
    if (a.type === 'try') {
      box.appendChild(el('p', '', (a.newest ? 'Update ' : 'Switch ') + t.project + ' on ' + t.machine + (a.newest ? " to this thread's newest merged work?" : " to this thread's work?")));
      if (['trying-this', 'trying-other', 'moved', 'stale'].includes(S.state)) box.appendChild(el('p', 'dim', 'Anything changed while trying will be backed up first.'));
      box.appendChild(el('p', 'dim', "Close any app using the folder first. This brings in the thread's merged work so far; work agents have not yet merged into the thread is not included."));
    } else if (a.type === 'back') {
      box.appendChild(el('p', '', 'Switch ' + t.project + ' on ' + t.machine + ' back to what it had before?'));
      box.appendChild(el('p', 'dim', 'Anything changed while trying will be backed up first. Close any app using the folder first.'));
    } else {
      box.appendChild(el('p', '', a.type === 'recover' ? 'Finish recovering your copy?' : 'Mark this switch as done?'));
    }
    const row = el('div', 'actions');
    row.appendChild(copyButton('confirm', 'Confirm', 'primary small', () => { copy.ask = null; if (a.type === 'try' && thread().archived) { renderCopy(); return; } copyWrite(a.type === 'try' ? { action: 'try' } : { action: a.type, version: a.version }); }, lock));
    row.appendChild(copyButton('cancel', 'Cancel', 'small', () => { copy.ask = null; renderCopy(); }));
    box.appendChild(row); copyEl.appendChild(box);
  }
  if (S && S.state !== 'error' && S.kept && S.kept.length) {
    copyEl.appendChild(el('p', 'copy-kept-title', 'Saved commits'));
    const ul = el('ul', 'copy-kept');
    for (const k of S.kept) {
      const li = el('li', 'copy-kept-item');
      const info = el('div', 'copy-kept-info');
      info.appendChild(el('span', '', k.label));
      const flags = [k.at ? new Date(k.at).toLocaleDateString() : '', k.ref, k.missing ? 'missing' : '', k.old_identity ? 'in the copy that used to be here' : ''].filter(Boolean).join(' · ');
      info.appendChild(el('span', 'dim copy-kept-meta', flags));
      if (k.files && k.files.length) info.appendChild(plural(k.files, k.files_count || k.files.length));
      li.appendChild(info);
      if (copy.ask && copy.ask.type === 'forget' && copy.ask.ref === k.ref) {
        const row = el('div', 'actions');
        row.appendChild(el('span', 'dim', 'Delete this saved commit?'));
        row.appendChild(copyButton('confirm-delete:' + k.ref, 'Confirm delete', 'danger small', () => { const version = copy.ask.version; copy.ask = null; copyWrite({ action: 'forget', version, kept: k.ref }); }, lock));
        row.appendChild(copyButton('cancel-delete:' + k.ref, 'Cancel', 'small', () => { copy.ask = null; renderCopy(); }));
        li.appendChild(row);
      } else li.appendChild(copyButton('delete:' + k.ref, 'Delete', 'danger small', () => { copy.ask = { type: 'forget', ref: k.ref, version: S.version, state: S.state }; renderCopy(); }, lock));
      ul.appendChild(li);
    }
    copyEl.appendChild(ul);
  }
  if (copy.error) copyEl.appendChild(el('div', 'card-error', copy.error));
}
function copyTake(S) { if (S) copy.status = S; }
// A copy button with a key that finds it again after a redraw.
function copyButton(key, label, cls, onclick, disabled) {
  const b = button(label, cls, onclick, disabled);
  b.dataset.copyKey = key;
  return b;
}
// fetch throws a TypeError on a network failure in every browser; show our sentence, not the browser's text.
function copyErrorText(e) { return e instanceof TypeError ? "Can't reach the hub." : e.message; }
export async function copyLoad(quiet) {
  const seq = ++copy.seq;
  copy.loading = true; renderCopy();
  try {
    const res = await fetch(T + '/try');
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.error || out.detail || 'http ' + res.status);
    if (seq === copy.seq) { copy.status = out; if (!quiet || copy.errorFrom === 'load') { copy.error = ''; copy.errorFrom = ''; } }
  } catch (e) { if (seq === copy.seq && (!quiet || !copy.error) ) { copy.error = copyErrorText(e); copy.errorFrom = 'load'; } }
  finally { if (seq === copy.seq) copy.loading = false; renderCopy(); }
  if (seq === copy.seq) copySchedule();
}
export function copyFresh() { if (data && isMulti(thread())) return; if (copy.started && !copy.loading && !copy.sending && !copy.timer) copyLoad(true); }
// Re-read every 3 seconds while a switch runs, then show `last`.
function copySchedule() {
  clearTimeout(copy.timer); copy.timer = null;
  const running = copy.status && copy.status.state === 'busy';
  if (!running) { if (copy.waiting) { copy.waiting = false; renderCopy(); } return; }
  copy.timer = setTimeout(() => copyLoad(true), 3000);
}
async function copyWrite(body) {
  if (copy.sending) return;
  ++copy.seq; copy.loading = false;
  copy.sending = true; copy.touched = true; copy.error = ''; copy.ask = null; renderCopy();
  let reread = false;
  try {
    const res = await fetch(T + '/try', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    let out;
    try { out = await res.json(); } catch (_) { throw new TypeError('Invalid response'); }
    if (!res.ok) throw new Error(out.error || out.detail || 'http ' + res.status);
    copyTake(out.status);
    if (out.accepted === false) { copy.error = out.reason || 'That did not work.'; copy.errorFrom = 'write'; reread = true; }
    else if (out.accepted === true) copy.waiting = true;
  } catch (e) { copy.error = copyErrorText(e); copy.errorFrom = 'write'; reread = true; }
  finally { copy.sending = false; renderCopy(); }
  if (reread) { copy.waiting = false; await copyLoad(true); } else copySchedule();
}

// ---- the right column: this thread's files ----
export const imageHref = (card) => pictureHref(card) + '&view=image';
export const pictureHref = (card) => '/wheelchair/app/picture?thread=' + encodeURIComponent(id) + '&card=' + encodeURIComponent(card.id);
const asideTitle = (a) => 'Aside: ' + String((a.anchor && a.anchor.quote) || '').slice(0, 40);
// One entry per picture file (the latest card for it wins), then one per saved aside graph.
// Every round's pictures, or one round's when it is named.
function pictureList(n) {
  const byFile = new Map();
  for (const c of data.cards) if (isArtifact(c) && (!n || (c.round_number || 1) === n)) { byFile.delete(window.WCDiagram.fileKey(c)); byFile.set(window.WCDiagram.fileKey(c), c); }
  const out = [...byFile.values()].map((c) => ({ title: c.title || window.WCDiagram.artifactName(c), href: pictureHref(c), mockup: c.format === 'mockup' ? c.id : '' }));
  if (n && n !== thread().round?.n) return out; // side chats carry no round, so they stay with the current one
  for (const a of data.asides || []) {
    for (const g of a.graphs || []) {
      out.push({ title: asideTitle(a), href: '/wheelchair/app/picture?thread=' + encodeURIComponent(id) + '&aside=' + encodeURIComponent(a.id) + '&entry=' + g.entry });
    }
  }
  return out;
}
const slugQuery = (roundSlug) => (roundSlug ? '&slug=' + encodeURIComponent(roundSlug) : '');
export const docHref = (f, roundSlug) => '/wheelchair/app/doc?thread=' + encodeURIComponent(id) + '&file=' + encodeURIComponent(f) + slugQuery(roundSlug);
const docDownload = (f, roundSlug) => T + '/doc?file=' + encodeURIComponent(f) + '&download=1' + slugQuery(roundSlug);
export const REMOVED = 'Removed when the thread was archived';
export function humanSize(n) {
  if (!(n >= 0)) return '';
  if (n < 1024) return n + ' B';
  if (n < 1000 * 1024) return Math.round(n / 1024) + ' KB';
  return (n / 1024 / 1024).toFixed(1) + ' MB';
}
// The `file` and `image` cards the user was sent, newest first; retracted and pre-import cards are skipped.
function sentList() {
  return data.cards.filter((c) => (c.kind === 'file' || c.kind === 'image') && c.file && !c.retracted_at && sinceImport(c.created_at || c.at))
    .map((c, i) => ({ c, i, t: Date.parse(c.created_at || c.at) || 0 }))
    .sort((x, y) => (y.t - x.t) || (y.i - x.i)).map((x) => x.c);
}
export const sentName = (c) => c.kind === 'file' ? (c.name || c.file) : String(c.file).replace(/^\d+-/, '');
export const sentUrl = (c) => T + '/files/' + encodeURIComponent(c.file), sentImageLink = (link, c) => window.WCImagePopup.attach(link, { src: sentUrl(c), title: c.title, name: sentName(c) });
// On an archived thread a stored file can be opened only if the machine kept it (thread.kept_files) or checked it was
// still there during cleanup (thread.archive_available_files, safe stored names). The two are told apart: a file only
// checked during cleanup may not be there once cleanup finishes.
export const SAFE_STORED = /^[0-9]+-[A-Za-z0-9._-]+$/;
const storedNames = (list) => (Array.isArray(list) ? list.filter((n) => typeof n === 'string' && SAFE_STORED.test(n)) : []);
export function archiveFileState(file) {
  const t = thread();
  if (!t.archived) return 'live';
  if (Array.isArray(t.kept_files) && t.kept_files.includes(file)) return 'kept';
  if (storedNames(t.archive_available_files).includes(file)) return 'available';
  return null;
}
export const sentAvailable = (c) => Boolean(archiveFileState(c.file));
export const previewAvailable = (img) => Boolean(img && (!img.complete || img.naturalWidth));
export const AVAILABLE_NOTE = 'Available now; cleanup is still checking it';
export const sentPreview = (c) => c.kind === 'file' && window.WCFilePreview && window.WCFilePreview.previewable(c.name || c.file, c.size);
const earlierRounds = () => data.earlier_rounds || [];
export function filesCount() { return ((data.documents || []).length) + earlierRounds().length + pictureList().length + sentList().length; }
// Both the right column and the phone panel are filled by this one function.
function fillFiles(into) {
  into.textContent = '';
  const past = earlierRounds();
  const docs = data.documents || []; const pictures = pictureList(past.length ? thread().round?.n : undefined);
  const docRow = (f, roundSlug) => {
    const row = el('div', 'file-row');
    const a = el('a', 'file', f); a.href = docHref(f, roundSlug); row.appendChild(a);
    const d = el('a', 'file-dl', 'Download'); d.href = docDownload(f, roundSlug); row.appendChild(d);
    return row;
  };
  if (docs.length || pictures.length || past.length) {
    const sec = el('div', 'files-section'); sec.appendChild(el('h3', '', 'Project documents'));
    const list = el('div', 'file-list');
    if (docs.length) { const all = el('a', 'file-dl docs-zip', 'Download all'); all.href = T + '/docs.zip'; list.appendChild(all); }
    if (past.length) {
      const now = el('div', 'files-round', roundName(thread().round || { n: past[past.length - 1].n + 1 }));
      now.appendChild(el('span', 'dim', ' \u00b7 Current')); list.appendChild(now);
      if (!docs.length) list.appendChild(el('span', 'dim', 'No documents yet'));
    }
    // Every link names its plan, so it still opens that plan once a later round has its own.
    for (const f of docs) list.appendChild(docRow(f, thread().slug));
    const addPictures = (into, pictures) => {
      if (!pictures.length) return;
      into.appendChild(el('span', 'file dim', 'artifacts/ \u00b7 ' + pictures.length + (pictures.length === 1 ? ' artifact' : ' artifacts')));
      for (const p of pictures) {
        const a = el('a', 'file graph', p.title); a.href = p.href; into.appendChild(a);
        // A mockup entry opens in the popup. The phone sheet hides while it is open and comes back, with focus here, on close.
        if (p.mockup) a.addEventListener('click', (ev) => popupClick(ev, a, () => ({ card: p.mockup, files: { key: p.href } })));
      }
    };
    addPictures(list, pictures);
    sec.appendChild(list);
    for (const round of [...past].sort((a, b) => b.n - a.n)) {
      const fold = el('details', 'files-earlier'); fold.dataset.round = round.n;
      const key = 'files:' + round.n; fold.open = Boolean(roundFolds[key]);
      // The same panel is drawn beside the chat and in the phone sheet.
      fold.addEventListener('toggle', () => { roundFolds[key] = fold.open; });
      fold.appendChild(el('summary', '', roundName(round)));
      const rows = el('div', 'file-list');
      if (round.unavailable) rows.appendChild(el('span', 'dim', "Can't reach " + thread().machine));
      else if (!(round.documents || []).length) rows.appendChild(el('span', 'dim', 'No documents'));
      else for (const f of round.documents) rows.appendChild(docRow(f, round.slug));
      addPictures(rows, pictureList(round.n));
      fold.appendChild(rows); sec.appendChild(fold);
    }
    into.appendChild(sec);
  }
  const sent = sentList();
  if (sent.length) {
    const sec = el('div', 'files-section'); sec.appendChild(el('h3', '', 'Sent to you'));
    const list = el('div', 'file-list');
    for (const c of sent) {
      const row = el('div', 'file-row sent-row');
      const isImage = c.kind === 'image';
      const available = sentAvailable(c);
      if (isImage && available) { const a = el('a', 'file', c.title); a.href = sentUrl(c); row.appendChild(sentImageLink(a, c)); }
      else if (available && sentPreview(c)) { const a = el('a', 'file', c.title); a.href = window.WCFilePreview.href(id, c.file); row.appendChild(a); }
      else row.appendChild(el('span', 'file-title', c.title));
      row.appendChild(el('span', 'file-meta dim', [sentName(c), isImage ? '' : humanSize(c.size)].filter(Boolean).join(' \u00b7 ')));
      if (!available) row.appendChild(el('span', 'file-meta dim', REMOVED));
      else if (archiveFileState(c.file) === 'available') row.appendChild(el('span', 'file-meta dim', AVAILABLE_NOTE));
      if (available) { const d = el('a', 'file-dl', 'Download'); d.href = sentUrl(c); d.setAttribute('download', sentName(c)); row.appendChild(d); }
      list.appendChild(row);
    }
    sec.appendChild(list); into.appendChild(sec);
  }
}
export function renderFiles() {
  keepSheetFocus(() => {
    fillFiles(filesEl);
    fillFiles(filesPanel);
    mountCopy();
  });
}

// ---- the phone's Files sheet ----
const sheetFocusKey = (n) => (n.dataset.copyKey ? 'copy ' + n.dataset.copyKey : n.tagName === 'A' ? 'link ' + n.className + ' ' + n.getAttribute('href') : '');
// A live redraw replaces the sheet's links and buttons: keep focus on the same one, else on Close.
function keepSheetFocus(redraw) {
  const active = document.activeElement;
  const key = !filesSheet.hidden && filesPanel.contains(active) ? sheetFocusKey(active) : null;
  redraw();
  if (key === null || filesSheet.hidden) return;
  const next = key && [...filesPanel.querySelectorAll('a, button')].find((n) => sheetFocusKey(n) === key);
  if (next) { next.focus({ preventScroll: true }); next.scrollIntoView({ block: 'nearest' }); }
  if (!next || document.activeElement !== next) filesClose.focus({ preventScroll: true });
}
export const behindSheet = () => [$('app-nav'), shellEl, ...document.querySelectorAll('.wc-asst-float')];
export function setPanel(open) {
  const next = open && filesPanel.children.length > 0;
  if (next === !filesSheet.hidden) return;
  // An open aside covers the page, and the sheet would make it inert.
  if (next && (!asidePanel.hidden || document.body.classList.contains('aside-open'))) return;
  if (next) setMenuOpen(false);
  else if (filesSheet.contains(document.activeElement)) document.activeElement.blur();
  filesSheet.hidden = !next;
  document.body.classList.toggle('files-sheet-open', next);
  filesToggle.setAttribute('aria-expanded', String(next));
  for (const n of behindSheet()) if (n) n.inert = next;
  if (next) { filesClose.focus(); copyFresh(); }
  else if (!wideScreen.matches && !focusHead('files-toggle')) focusHead('menu-toggle');
}
// Tab and Shift+Tab stay inside the sheet.
function trapTab(ev) {
  const dialog = filesSheet.querySelector('.files-sheet-dialog');
  const items = [...dialog.querySelectorAll('a[href], button:not(:disabled)')].filter((n) => n.getClientRects().length);
  const edge = ev.shiftKey ? items[0] : items[items.length - 1];
  if (document.activeElement !== edge && dialog.contains(document.activeElement)) return;
  ev.preventDefault();
  items[ev.shiftKey ? items.length - 1 : 0].focus();
}

export function startFilesToggle() {
  filesToggle.id = 'files-toggle'; filesToggle.hidden = true;
  filesToggle.dataset.headFocus = 'files-toggle';
  filesToggle.setAttribute('aria-controls', 'files-sheet'); filesToggle.setAttribute('aria-expanded', 'false');
}

export function startCopy() {
  copyEl.id = 'copy'; copyEl.setAttribute('aria-label', 'Your copy');
  wideScreen.addEventListener('change', () => {
    if (!data) return;
    setMenuOpen(false); setPanel(false);
    sigs.head = null; renderHead();
    mountCopy();
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && data) copyFresh(); });
}

export function startFilesPanel() {
  filesToggle.addEventListener('click', () => setPanel(filesSheet.hidden));
  filesClose.addEventListener('click', () => setPanel(false));
  filesSheet.querySelector('.files-sheet-backdrop').addEventListener('click', () => setPanel(false));
  filesPanel.addEventListener('click', (e) => { if (e.target.closest('a')) setPanel(false); });
}

export function startFilesKeys() {
  document.addEventListener('keydown', (ev) => {
    if (!filesSheet.hidden) {
      if (document.querySelector('.wc-asst-panel:not([hidden]), #aside-panel:not([hidden])')) return;
      if (ev.key === 'Escape') { ev.stopPropagation(); setPanel(false); }
      else if (ev.key === 'Tab') trapTab(ev);
    } else if (ev.key === 'Escape' && menuOpen) { ev.preventDefault(); setMenuOpen(false); focusHead('menu-toggle'); }
  });
}
