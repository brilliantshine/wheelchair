// Mockups popup
import { id, T, $, headEl, filesEl, filesPanel, chatEl, filesSheet, filesClose, asidePanel, shellEl, el, button, wideScreen } from './page.js';
import { data, sigs, thread, planRoot, isArtifact, canSendNow, cantSendWhy } from './thread-data.js';
import { applySideCollapsed, chatPlace, restorePlace } from './layout.js';
import { sendAsUser } from './messages.js';
import { focusHead } from './head-menu.js';
import { filesToggle, sentUrl, sentAvailable, behindSheet, setPanel } from './files.js';
import { fallbackTimeline } from './chat.js';
import { historyDate } from './gallery.js';
import { groupPicks, LABELLED_SETS, setLabel, changedOf, memberOf, versionAt, versionName, sourceVersion, screenRows, chip, buildGroup } from './mockups.js';
import { render, poll } from './refresh.js';

// ---- the Mockups popup: the original of the picked screen, with the screens beside it ----
export let overlay = null;
function overlayVersions() {
  const g = data?.gallery; if (!g) return [];
  const sets = [...g.versions].reverse();
  if (g.earlier) sets.push({ ...g.earlier, id: 'earlier' });
  return sets;
}
const overlaySet = (vid) => !data?.gallery ? undefined : vid === 'earlier' ? data.gallery.earlier : data.gallery.versions.find((v) => v.id === vid);
const overlayVersion = (g) => g.current && overlaySet(g.current) ? g.current : g.versions.at(-1)?.id || 'earlier';
function overlayDefault(want = {}) {
  const g = data.gallery;
  const version = want.version && overlaySet(want.version) ? want.version : overlayVersion(g);
  const set = overlaySet(version);
  return { version, member: want.member && set?.members.includes(want.member) ? want.member : set?.members[0] || null };
}
// The popup keeps each mockup's descriptor to itself, separate from the live gallery.
// The originals that have an unsent draft, kept (as the card they were drawn from) so the draft can still be shown if the original goes
// away. An entry lives exactly as long as its draft and is only ever read to draw that draft; it never makes an original "available".
const draftScreens = new Map();
// A card the thread still holds although it was retracted.
const heldCard = (cardId) => (data?.cards || []).find((c) => c.id === cardId && isArtifact(c) && c.format === 'mockup') || null;
// Whether the exact original a descriptor names is gone from the thread's current data. A row or card that is merely off the loaded page
// says nothing about its file, so only a loaded row that no longer names the same file, size or reachable media counts as gone.
function popupGone(d, side = 'mockup') {
  const x = d.popup;
  const image = d.built?.card;
  if (x.kind === 'comparison') {
    const group = data && (data._timelineCards || fallbackTimeline(data)).find((c) => c.kind === 'comparison' && c.comparison?.id === x.group);
    if (!group) return false;
    const entry = group.comparison.entries.find((e) => e.id === x.entry);
    if (side === 'built') return entry?.built?.availability !== 'available' || entry.built.card?.id !== image?.id || entry.built.card?.file !== image?.file;
    if (d.missing) return !entry;
    const m = entry?.mockup;
    return !m || m.file !== x.file || m.width !== d.width || m.height !== d.height || m.availability === 'unavailable';
  }
  if (x.kind === 'image') {
    const c = (data?.cards || []).find((k) => k.id === x.card);
    if (!c) return false;
    if (c.retracted_at || c.replaced) return true;
    if (side === 'built') return c.file !== image?.file;
    return !c.mockup || c.mockup.artifact !== d.artifact || c.mockup.graph !== d.graph || c.mockup.width !== d.width || c.mockup.height !== d.height;
  }
  return false;
}
// The original one screen of the popup shows, and whether it can still be reached. A live card refreshes the popup's own snapshot; a
// snapshot with no live card is the same original, now unavailable, with its draft. No other original ever stands in for it.
function popupResolve(o, cardId) {
  if (!cardId) return { card: null, gone: true };
  const kept = o.screens.get(cardId);
  if (kept && kept.popup) return { card: kept, missing: !!kept.missing && !popupGone(kept), gone: popupGone(kept) };
  const live = memberOf(cardId);
  if (live) { o.screens.set(cardId, live); return { card: live, gone: false }; }
  const old = kept || draftScreens.get(cardId) || heldCard(cardId);
  if (old) o.screens.set(cardId, old);
  return { card: old || null, gone: true };
}
// A plain click on an Open full size link opens the popup; a modified click or a middle click keeps the picture page.
export function popupClick(ev, link, target) {
  if (ev.defaultPrevented || ev.button || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) return;
  const want = typeof target === 'function' ? target() : target;
  if (!want) return;
  ev.preventDefault(); ev.stopPropagation();
  openMockups({ ...want, opener: link });
}
const popupOpenerKey = (n) => n && n.getAttribute && n.getAttribute('href') || '';
// Where focus goes back to on the thread's Files list (the desktop column or the phone sheet) for an entry that opened the popup.
function filesEntry(href) {
  const area = wideScreen.matches ? filesEl : filesPanel;
  return [...area.querySelectorAll('a')].find((n) => popupOpenerKey(n) === href) || null;
}
export function openMockups(opts = {}) {
  const g = data?.gallery;
  let fixed = opts.fixed || null;
  const named = opts.member || opts.card;
  const member = named ? (g?.aliases?.[named] || named) : null;
  let version = opts.version;
  if (!fixed && member && !version && g) {
    const current = overlaySet(overlayVersion(g));
    version = current?.members.includes(member) ? overlayVersion(g) : [...g.versions].reverse().find((v) => v.members.includes(member))?.id;
  }
  if (!fixed && opts.card && (!member || !version)) fixed = { ids: [opts.card], eyebrow: 'Mockup' };
  if (!fixed && member && !overlaySet(version)?.members.includes(member)) fixed = { ids: [member], eyebrow: 'Mockup' };
  if (!fixed && !g) return;
  const pick = () => fixed ? { version: null, member: (member && fixed.ids.includes(member) ? member : opts.member && fixed.ids.includes(opts.member) ? opts.member : fixed.ids[0]) || null } : overlayDefault({ ...opts, version, member });
  if (overlay) {
    overlay.fixed = fixed; overlay.state = pick(); overlay.known = null; overlay.openingView = window.WCMockupViews.openingView(opts, member);
    if (fixed?.screens) for (const screen of fixed.screens) overlay.screens.set(screen.id, screen);
    updateOverlay(); window.WCMockupViews.reveal(overlay, overlay.state.member); return;
  }
  // A phone's aside covers the page; on a wide screen it stays mounted, inert, behind the popup. The phone Files sheet is hidden
  // while the popup is open and comes back when it closes.
  if ((!asidePanel.hidden || document.body.classList.contains('aside-open')) && !wideScreen.matches) return;
  let sheet = null;
  if (!filesSheet.hidden) {
    if (!opts.files) return;
    sheet = { key: opts.files.key };
    filesSheet.hidden = true; document.body.classList.remove('files-sheet-open'); filesToggle.setAttribute('aria-expanded', 'false');
    for (const n of behindSheet()) if (n) n.inert = false;
  }
  const place = chatPlace(true);
  const opener = opts.opener || (document.activeElement !== document.body ? document.activeElement : null);
  const wrap = el('div', 'mo');
  const scrim = el('div', 'mo-scrim'); scrim.addEventListener('click', closeMockups);
  const dialog = el('div', 'mo-dialog'); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true'); dialog.setAttribute('aria-labelledby', 'mo-title'); dialog.setAttribute('aria-describedby', 'mo-hint');
  const head = el('div', 'mo-head');
  const titles = el('div', 'mo-titles');
  const eyebrow = el('div', 'mg-eyebrow', 'Current mockups'); eyebrow.id = 'mo-eyebrow';
  const title = el('h2', 'mo-title'); title.id = 'mo-title'; title.tabIndex = -1;
  titles.append(eyebrow, title);
  const historyBtn = button('Version history', 'mo-history-toggle', () => { overlay.history = !overlay.history; if (overlay.history) overlay.filesOpen = false; updateOverlay(); });
  historyBtn.setAttribute('aria-expanded', 'false');
  const filesBtn = button('Files', 'mo-files', () => { overlay.filesOpen = !overlay.filesOpen; if (overlay.filesOpen) overlay.history = false; updateOverlay(); });
  filesBtn.setAttribute('aria-expanded', 'false');
  const close = button('', 'mo-close primary', () => closeMockups());
  close.append(el('span', '', '×'), document.createTextNode(' '), el('span', 'mo-close-text', 'Close'));
  close.setAttribute('aria-label', 'Close');
  head.append(titles, historyBtn, filesBtn, close);
  const warning = el('p', 'mo-warning'); warning.hidden = true;
  const historyPanel = el('div', 'mo-history'); historyPanel.hidden = true;
  // The Files view: this original's downloads, and the way on to the thread's own files.
  const filesView = el('div', 'mo-files-view'); filesView.hidden = true;
  const htmlLink = el('a', 'btn small mo-dl-html', 'Download HTML');
  const pngBtn = button('Download PNG', 'btn small mo-dl-png', () => window.WCMockupViews.downloadPng(overlay, () => overlay));
  const threadFiles = button('Open thread files', 'btn small mo-thread-files', () => {
    closeMockups({ focus: false });
    if (!wideScreen.matches) { setPanel(true); return; }
    // The desktop Files column comes back if it was collapsed (the saved choice stays), and focus lands on a Files control that can be used.
    if (shellEl.classList.contains('side-collapsed')) applySideCollapsed(false);
    const target = [...filesEl.querySelectorAll('a[href], button:not(:disabled)')].find((n) => n.getClientRects().length) || $('side-collapse');
    if (target && target.getClientRects().length) target.focus({ preventScroll: true });
    else if (!focusHead('menu-toggle')) { headEl.tabIndex = -1; headEl.focus({ preventScroll: true }); }
  });
  const filesNote = el('p', 'mo-files-note dim'); filesNote.setAttribute('role', 'alert'); filesNote.hidden = true;
  const filesRow = el('div', 'mo-files-actions'); filesRow.append(htmlLink, pngBtn, threadFiles);
  filesView.append(filesRow, filesNote);
  // The toolbar: previous and next, the screen's name, its size, zoom, and the spot-comment button; a phone swaps the arrows for a picker.
  const tool = el('div', 'mo-tool');
  const prevBtn = button('‹ Prev', 'mo-prev', () => stepScreen(-1));
  const nameEl = el('span', 'mo-name');
  const nextBtn = button('Next ›', 'mo-next', () => stepScreen(1));
  const pickerBtn = button('', 'mo-picker', () => { dialog.classList.toggle('picker-open'); pickerBtn.setAttribute('aria-expanded', String(dialog.classList.contains('picker-open'))); });
  pickerBtn.setAttribute('aria-expanded', 'false'); pickerBtn.setAttribute('aria-label', 'Choose a screen');
  const infoEl = el('span', 'mo-info dim');
  const zoomEl = el('div', 'mo-zoom'); zoomEl.hidden = true;
  const spotHostEl = el('div', 'mo-spot-host');
  const views = window.WCMockupViews.create(() => overlay?.viewer?.setMode(), () => updateOverlay());
  tool.append(prevBtn, nameEl, nextBtn, pickerBtn, views.views, el('span', 'mo-grow'), infoEl, zoomEl, views.modes, spotHostEl);
  const body = el('div', 'mo-body');
  // The way back is said to assistive technology with the dialog, and not as a paragraph among the screens.
  const hint = el('p', 'mo-hint'); hint.id = 'mo-hint';
  dialog.append(head, warning, historyPanel, filesView, tool, body, hint);
  wrap.append(scrim, dialog);
  document.body.append(wrap);
  // The chat row nearest the middle of the screen is the one the return marker names.
  const mid = window.innerHeight / 2;
  const rowsSeen = place.seen.map(([key]) => chatEl.querySelector('[data-key="' + CSS.escape(key) + '"]')).filter(Boolean);
  const marked = rowsSeen.find((n) => { const r = n.getBoundingClientRect(); return r.top <= mid && r.bottom >= mid; }) || rowsSeen[0] || null;
  if (marked) marked.classList.add('return-mark');
  hint.textContent = marked ? 'Closing returns you to the spot marked “You were here”.' : 'Closing returns you to the chat.';
  const inertBefore = behindSheet().filter(Boolean).map((n) => [n, n.inert]);
  for (const [n] of inertBefore) n.inert = true;
  document.body.classList.add('mockups-open');
  // A phone's soft keyboard shrinks and scrolls only the visual viewport: the dialog follows it, so the composer stays in view.
  const visual = window.visualViewport;
  const fitVisual = () => {
    if (!visual) return;
    dialog.style.setProperty('--mo-vh', visual.height + 'px');
    dialog.style.setProperty('--mo-vt', visual.offsetTop + 'px');
    dialog.style.setProperty('--mo-vl', visual.offsetLeft + 'px');
    dialog.style.setProperty('--mo-vw', visual.width + 'px');
    dialog.classList.toggle('short', visual.height < 560);
    // Whatever the layout width, a visual viewport that is smaller than the layout viewport or scrolled inside it (a keyboard, a pinch) moves
    // the dialog onto what can be seen.
    dialog.classList.toggle('follows-visual', visual.height < window.innerHeight - 1 || visual.width < window.innerWidth - 1 || visual.offsetTop > 0.5 || visual.offsetLeft > 0.5);
  };
  if (visual) { visual.addEventListener('resize', fitVisual); visual.addEventListener('scroll', fitVisual); fitVisual(); }
  // On a phone the head names the selected screen and its version; wider, it names the set.
  const phone = window.matchMedia('(max-width: 599px)');
  const onPhone = () => { if (overlay && overlay.dialog === dialog) updateOverlay(); };
  phone.addEventListener('change', onPhone);
  overlay = { wrap, dialog, title, eyebrow, historyBtn, filesBtn, historyPanel, filesView, htmlLink, pngBtn, filesNote, tool, prevBtn, nextBtn, nameEl, pickerBtn, infoEl, zoomEl, spotHostEl,
    warning, body, hint, views, openingView: window.WCMockupViews.openingView(opts, member), state: null, fixed, known: null, screens: new Map(), png: new Map(), history: false, filesOpen: false, group: null, groupKey: null, viewer: null, stage: null,
    place, opener, openerRow: opts.row || null, reopen: opts.reopen || null, files: opts.files ? { href: opts.files.key, sheet } : null, marked, inertBefore,
    markedKey: marked?.dataset.key || null, visual, fitVisual, phone, onPhone };
  if (fixed?.screens) for (const screen of fixed.screens) overlay.screens.set(screen.id, screen);
  overlay.state = pick();
  updateOverlay();
  title.focus({ preventScroll: true });
}
function stepScreen(delta) {
  const o = overlay; if (!o || !o.group) return;
  const at = o.ids.indexOf(o.group.selected()), next = o.ids[at + delta];
  if (next) o.group.pick(next, { announce: true });
}
function closeMockups(how = {}) {
  if (!overlay) return;
  const o = overlay; overlay = null;
  window.WCMockupViews.destroy(o);
  if (o.visual) { o.visual.removeEventListener('resize', o.fitVisual); o.visual.removeEventListener('scroll', o.fitVisual); }
  o.phone.removeEventListener('change', o.onPhone);
  o.wrap.remove();
  for (const [n, was] of o.inertBefore) n.inert = was;
  document.body.classList.remove('mockups-open');
  chatEl.querySelectorAll('.return-mark').forEach((n) => n.classList.remove('return-mark'));
  restorePlace({ near: false, seen: o.place.seen });
  if (how.focus === false) return;
  // The phone's Files sheet comes back with focus on the entry that opened the popup, else its Close; an empty list cannot reopen.
  if (o.files && o.files.sheet && wideScreen.matches) {
    // The window grew to a desktop while the popup was open: the sheet is not shown at this width, so it stays closed and focus goes
    // to the same entry in the desktop Files column when it is visible, else to the thread header.
    const entry = filesEntry(o.files.href);
    if (entry && entry.getClientRects().length) entry.focus({ preventScroll: true });
    else if (!focusHead('menu-toggle')) { headEl.tabIndex = -1; headEl.focus({ preventScroll: true }); }
    return;
  }
  if (o.files && o.files.sheet) {
    setPanel(true);
    if (!filesSheet.hidden) {
      const entry = filesEntry(o.files.href);
      if (entry) entry.focus({ preventScroll: true }); else filesClose.focus({ preventScroll: true });
    } else if (!focusHead('menu-toggle')) { headEl.tabIndex = -1; headEl.focus({ preventScroll: true }); }
    return;
  }
  const opener = o.opener && o.opener.isConnected && o.opener.getClientRects().length ? o.opener
    : (o.files && filesEntry(o.files.href)) || (o.reopen && o.reopen())
    || (o.openerRow && chatEl.querySelector('[data-key="' + CSS.escape(o.openerRow) + '"] .mg-open-version')) || null;
  if (opener && opener.getClientRects().length) opener.focus({ preventScroll: true });
  else if (!focusHead('gallery')) headEl.focus({ preventScroll: true });
}
function popupDeps(o) {
  return {
    resolve: popupResolve, drafts: draftScreens, current: () => overlay, built: data?.gallery_built, sentUrl, sentAvailable,
    fixedGone: popupGone,
    context: { id, archived: thread().archived, worktree: planRoot(thread()) }, base: T,
    canSend: canSendNow,
    send: async (text) => {
      const why = cantSendWhy();
      if (why) throw new Error(why);
      await sendAsUser(text);
      sigs.chat = null;
      render();
      poll();
    },
  };
}
function paintTool(o, ids, sel, i, set, vid) {
  const r = sel ? popupResolve(o, sel) : { card: null };
  const card = r.card;
  const row = screenRows(ids)[i];
  const name = (card && card.title) || row?.name || '';
  o.nameEl.textContent = name;
  o.pickerBtn.replaceChildren(el('span', 'mo-picker-label', (i + 1) + '/' + ids.length + ' ' + name), el('span', 'mo-caret', '▾'));
  const v = set && sel && vid !== 'earlier' ? sourceVersion(sel, data.gallery.versions.findIndex((x) => x.id === vid)) : null;
  o.infoEl.textContent = [v ? 'Version ' + v : '', card && card.width > 0 ? card.width + ' × ' + card.height : ''].filter(Boolean).join(' · ');
  // A phone's head is one line: the screen's short name (up to its first comma) and its version. The full name stays in the picker, the
  // tooltip and the dialog's accessible name.
  const short = o.phone.matches && name ? name.split(/,\s+/)[0] : '';
  const version = v ? ' · Version\u00a0' + v : ''; // the version number stays with its word
  o.title.textContent = short ? short + version : o.setTitle;
  if (short) { o.title.title = name + version.replace('\u00a0', ' '); o.title.setAttribute('aria-label', o.title.title); }
  else { o.title.removeAttribute('title'); o.title.removeAttribute('aria-label'); }
  window.WCMockupViews.paintHeading(o, ids.length, vid && vid !== 'earlier' ? versionAt(vid) + 1 : null);
  const many = ids.length > 1;
  o.pickerBtn.hidden = !many;
  o.prevBtn.disabled = i <= 0; o.nextBtn.disabled = i >= ids.length - 1;
  o.dialog.classList.toggle('single', !many);
  if (!many) { o.dialog.classList.remove('picker-open'); o.pickerBtn.setAttribute('aria-expanded', 'false'); }
}
export function updateOverlay() {
  const o = overlay; if (!o) return;
  const g = data?.gallery;
  let ids, vid = null, set = null, i = -1, labelled = false;
  if (o.fixed) {
    ids = o.fixed.ids;
    o.eyebrow.textContent = o.fixed.eyebrow || 'Mockup';
    const only = ids.length === 1 ? popupResolve(o, ids[0]).card : null;
    o.setTitle = o.fixed.title || (ids.length === 1 ? (only?.title || 'Unavailable screen') : ids.length + ' screens');
    o.warning.hidden = true;
    o.historyBtn.hidden = true; o.history = false;
  } else {
    set = overlaySet(o.state.version) || null;
    if (set) {
      vid = o.state.version; const isCurrent = vid === g.current; i = g.versions.findIndex((v) => v.id === vid);
      labelled = LABELLED_SETS.has(setLabel(set));
      const count = set.members.length + (set.members.length === 1 ? ' screen' : ' screens');
      o.known = { ids: [...set.members], eyebrow: vid === 'earlier' ? 'Earlier mockups' : isCurrent ? 'Current mockups' : 'Earlier version',
        title: vid === 'earlier' ? count : count + ' · ' + (isCurrent ? (labelled ? setLabel(set) : 'latest ' + versionName(set)) : versionName(set)) };
    } else if (!o.known) o.known = { ids: o.state.member ? [o.state.member] : [], eyebrow: 'Mockup', title: '' };
    // When the version, or the whole gallery, has gone from the thread's data the popup keeps the screens and heading it last showed
    // and the original it has selected, which then stands as unavailable if its card is gone too.
    // The original the reader has selected and is working on (drawn, or holding an unsent draft) stays in its place when a poll drops it from
    // its set (a retracted original of "Earlier mockups"): it stands as unavailable, and its neighbor is never selected for it.
    const sel = o.state.member;
    if (set && sel && !o.known.ids.includes(sel) && o.keptSet && o.keptSet.vid === vid && o.keptSet.ids.includes(sel)) {
      const at = o.keptSet.ids.indexOf(sel);
      const live = o.known.ids.filter((x) => x !== sel);
      live.splice(Math.min(at, live.length), 0, sel);
      o.known.ids = live;
    }
    o.keptSet = set ? { vid, ids: [...o.known.ids] } : o.keptSet;
    ids = o.known.ids;
    o.eyebrow.textContent = o.known.eyebrow; o.setTitle = o.known.title;
    o.warning.hidden = !(g && data.gallery_warning); o.warning.textContent = (g && data.gallery_warning?.text) || '';
    if (!g) o.history = false;
    o.historyBtn.hidden = !g;
    o.historyBtn.setAttribute('aria-expanded', String(o.history));
    o.historyBtn.textContent = o.history ? 'Hide history' : 'Version history';
    o.historyBtn.setAttribute('aria-label', o.history ? 'Hide history' : 'Version history');
  }
  o.ids = ids;
  // A member of the viewed set: its source version and, with known provenance, whether it changed.
  const rowChip = (id) => {
    if (o.fixed || !set || vid === 'earlier') return null;
    // The rail's badge shows only the version; whether the screen changed stays in the row's accessible name and tooltip.
    const delta = labelled ? null : changedOf(set);
    if (!delta) {
      const n = sourceVersion(id, i);
      return n ? chip('V' + n, 'mut') : null;
    }
    const changed = delta.includes(id), n = sourceVersion(id, i) || (changed ? i + 1 : null);
    const full = (n ? 'V' + n + ' · ' : '') + (changed ? 'changed' : 'unchanged');
    const badge = chip(n ? 'V' + n : full, changed ? 'ok' : 'mut');
    badge.dataset.full = full;
    return badge;
  };
  o.rowChip = rowChip;
  const groupOcc = 'overlay';
  if (o.state.member) groupPicks.set(groupOcc, o.state.member);
  const sig = JSON.stringify(o.fixed ? ['fixed', ids] : set ? [vid, set.members, changedOf(set), setLabel(set), g.versions.length] : ['kept', ids]);
  if (!o.group) {
    o.group = buildGroup({ occ: groupOcc, kind: 'overlay', ids, label: o.fixed ? (o.fixed.eyebrow || 'Mockup') : 'Current mockups',
      head: () => ({ eyebrow: '', title: '' }), rowChip: (id) => o.rowChip(id), resolve: (id) => o.fixed?.screens ? popupResolve(o, id).card : memberOf(id),
      onPick: (id, how) => {
        o.state.member = id;
        if (o.dialog.classList.contains('picker-open')) { o.dialog.classList.remove('picker-open'); o.pickerBtn.setAttribute('aria-expanded', 'false'); o.pickerBtn.focus({ preventScroll: true }); }
        updateOverlay();
        window.WCMockupViews.picked(o, id, how);
      },
      mountStage: (sel, card, stage) => { if (overlay !== o) return; o.stage = stage; } });
    o.body.replaceChildren(o.group.node);
    // The list and the keys sit in the rail beside the canvas.
    const main = o.group.node.querySelector('.mg-main');
    const keys = el('p', 'mo-keys dim'); o.views.setKeys(keys);
    const rail = el('aside', 'mo-rail'); rail.setAttribute('aria-label', 'Screens panel');
    rail.append(main.querySelector('.mg-list-head'), main.querySelector('.mg-list'), keys);
    main.append(rail);
  } else if (o.sig !== sig) { o.group.update(ids); o.group.refresh(); }
  else o.group.update(ids);
  o.sig = sig;
  o.state.member = o.group.selected();
  window.WCMockupViews.showView(o, popupDeps(o));
  paintTool(o, ids, o.state.member, Math.max(0, ids.indexOf(o.state.member)), set, vid);
  window.WCMockupViews.paintFilesView(o);
  // History: every saved version, "Earlier mockups" and the way back to the latest.
  o.historyPanel.hidden = !o.history || !!o.fixed || !g;
  if (o.history && !o.fixed && g) {
    const hsig = JSON.stringify([g.versions, g.earlier, g.current, vid]);
    if (o.historyPanel.dataset.sig !== hsig) {
      o.historyPanel.dataset.sig = hsig;
      const focusedVersion = o.historyPanel.contains(document.activeElement) ? document.activeElement.dataset.version : null;
      const focusedReturn = o.historyPanel.contains(document.activeElement) && document.activeElement.matches('.mo-return');
      o.historyPanel.textContent = '';
      for (const v of overlayVersions()) {
        const name = v.id === 'earlier' ? 'Earlier mockups' : versionName(v);
        const row = el('div', 'mo-history-row');
        const item = button('', 'mo-history-item', () => { o.state = { version: v.id, member: v.members[0] || null }; groupPicks.set('overlay', o.state.member); updateOverlay(); });
        item.dataset.version = v.id;
        const heading = el('span', 'mo-history-heading'); heading.append(el('strong', '', name));
        if (v.id === g.current) heading.append(el('span', 'mo-tag', 'Latest'));
        item.append(heading);
        if (v.created_at) item.append(el('small', '', historyDate(v.created_at, v.id === g.current)));
        row.append(item);
        if (v.id === vid) row.append(el('span', 'mo-tag', 'Viewing'));
        else if (v.id === g.current) {
          const latest = button('Return to current', 'btn small mo-return', () => { o.state = overlayDefault(); groupPicks.set('overlay', o.state.member); updateOverlay(); });
          latest.dataset.version = g.current; row.append(latest);
        }
        o.historyPanel.append(row);
      }
      const restore = focusedReturn && o.historyPanel.querySelector('.mo-return');
      if (restore) restore.focus(); else if (focusedVersion) o.historyPanel.querySelector('.mo-history-item[data-version="' + CSS.escape(focusedVersion) + '"]')?.focus();
    }
  }
}

export function startOverlayKeys() {
  // The Mockups overlay: Escape closes it and Tab stays inside it, unless an aside or the assistant is on top.
  document.addEventListener('keydown', (ev) => {
    if (!overlay || !filesSheet.hidden) return;
    // The popup is modal over an open desktop aside; only the assistant panel can still be above it.
    if (document.querySelector('.wc-asst-panel:not([hidden])')) return;
    if (ev.key === 'Escape') {
      ev.preventDefault(); ev.stopPropagation();
      if (overlay.dialog.classList.contains('picker-open')) { overlay.dialog.classList.remove('picker-open'); overlay.pickerBtn.setAttribute('aria-expanded', 'false'); overlay.pickerBtn.focus(); return; }
      closeMockups(); return;
    }
    if (ev.key !== 'Tab') return;
    const items = [...overlay.dialog.querySelectorAll('a[href], button:not(:disabled), textarea:not(:disabled), [tabindex="0"]')].filter((n) => n.getClientRects().length && !n.closest('[hidden]'));
    if (!items.length) return;
    const first = items[0], last = items[items.length - 1], active = document.activeElement;
    if (!overlay.dialog.contains(active) || active === overlay.title) { ev.preventDefault(); (ev.shiftKey ? last : first).focus(); return; }
    if (ev.shiftKey && active === first) { ev.preventDefault(); last.focus(); }
    else if (!ev.shiftKey && active === last) { ev.preventDefault(); first.focus(); }
  }, true);
}
