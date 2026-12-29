// Search, jumping to an entry
import { T, $, chatEl, filesSheet, asidePanel, wideScreen } from './page.js';
import { data, sigs } from './thread-data.js';
import { compactView, compactLatest, navigationToken, cutoffOf, pageView, compactPage, installView, supersedeView, setNavigationToken } from './chat-view.js';
import { showError, syncJump } from './layout.js';
import { menuOpen, focusHead, setMenuOpen } from './head-menu.js';
import { fallbackTimeline, selectingInChat } from './chat.js';
import { galleryDefault, updateGallery, setGallerySelection } from './gallery.js';
import { groupPicks } from './mockups.js';
import { overlay, openMockups } from './mockup-overlay.js';
import { render, poll } from './refresh.js';

const searchPanel = $('thread-search'), searchOpen = $('thread-search-open'), searchInput = $('thread-search-query');
export const searchStatus = $('thread-search-status'), searchResults = $('thread-search-results');
let searchGeneration = 0, searchAction = 0, searchSnapshot = null;
export function invalidateSearch() { searchGeneration++; searchAction++; searchSnapshot = null; }
export function searchMessage(message, retry = false) {
  searchStatus.replaceChildren(document.createTextNode(message));
  if (retry) {
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Retry';
    button.addEventListener('click', runSearch); searchStatus.append(' ', button);
  }
}
const searchTools = searchOpen.parentElement, searchJumps = document.querySelector('.thread-jumps');
function searchForeground() { return menuOpen || !filesSheet.hidden || !asidePanel.hidden || !!overlay || !!document.querySelector('.wc-asst-panel:not([hidden]), .aside-list:not([hidden])'); }
function closeSearch() { invalidateSearch(); searchResults.replaceChildren(); searchMessage(''); searchPanel.hidden = true; searchJumps.prepend(searchOpen); if (wideScreen.matches) searchOpen.focus({ preventScroll: true }); else if (!focusHead('search-direct')) focusHead('menu-toggle'); }
export function openSearch() { setMenuOpen(false); searchTools.append(searchOpen); searchPanel.hidden = false; searchPanel.scrollIntoView({ block: 'start' }); searchInput.focus({ preventScroll: true }); }
async function runSearch() {
  invalidateSearch();
  const generation = searchGeneration, query = searchInput.value.trim(), cutoff = compactView?.cutoff;
  searchResults.replaceChildren();
  if (!query || Array.from(query).length > 120) { searchMessage('Enter a phrase of 1–120 characters.'); return; }
  searchMessage('Searching…');
  try {
    const params = new URLSearchParams({ compact: '1', search: query });
    const res = await fetch(T + '/chat?' + params, { cache: 'no-store' });
    if (!res.ok) throw new Error('Search failed');
    const out = await res.json();
    if (generation !== searchGeneration || searchPanel.hidden || cutoff !== compactView?.cutoff) return;
    if (out.import_identity !== cutoff) { searchMessage('The thread changed. Search again.', true); return; }
    searchSnapshot = out;
    searchMessage(out.hits.length ? `${out.hits.length} result${out.hits.length === 1 ? '' : 's'}${out.has_more ? ' · More results available' : ''} · Select a result to open its message` : 'No matches found.');
    for (const hit of out.hits) {
      const row = document.createElement('button'); row.type = 'button'; row.className = 'thread-search-result';
      const label = document.createElement('strong'); label.textContent = hit.author + ' · ' + (hit.at ? new Date(hit.at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '');
      const go = document.createElement('span'); go.className = 'thread-search-go'; go.textContent = 'Open ↗';
      const excerpt = document.createElement('p'), mark = document.createElement('mark');
      const x = hit.excerpt; mark.textContent = x.match;
      excerpt.append(document.createTextNode((x.truncated_before ? '…' : '') + x.before), mark, document.createTextNode(x.after + (x.truncated_after ? '…' : '')));
      row.append(label, go, excerpt); row.addEventListener('click', () => void openSearchHit(hit, out, generation)); searchResults.append(row);
    }
  } catch (error) { if (generation === searchGeneration && !searchPanel.hidden) searchMessage('Could not search this thread.', true); }
}
async function openSearchHit(hit, snapshot, generation) {
  const action = ++searchAction;
  const active = () => action === searchAction && generation === searchGeneration && !searchPanel.hidden && searchSnapshot === snapshot;
  const current = () => active() && !searchForeground();
  const summary = () => searchMessage(`${snapshot.hits.length} result${snapshot.hits.length === 1 ? '' : 's'}${snapshot.has_more ? ' · More results available' : ''} · Select a result to open its message`);
  if (!current()) return;
  searchMessage('Opening message…');
  if (compactView?.cutoff !== snapshot.import_identity || compactLatest?.page.revision !== snapshot.revision || compactView?.revision !== snapshot.revision) {
    searchMessage('The thread changed. Search again to open this message.', true); return;
  }
  // A selection may have deferred drawing a newer version of this same row.
  if (sigs.chat !== null) sigs.chat = null;
  const selection = window.getSelection(); if (selection && selectingInChat()) selection.removeAllRanges();
  render({ keepPlace: true });
  const search = { snapshot, current, stale: false };
  const node = await focusChatTarget('row', hit.key, false, search);
  if (!active()) return;
  if (search.stale || compactView?.cutoff !== snapshot.import_identity || compactLatest?.page.revision !== snapshot.revision || compactView?.revision !== snapshot.revision) searchMessage('The thread changed. Search again to open this message.', true);
  else if (!current() || node) summary();
  else searchMessage('Could not open this result. Search again.', true);
}
function chatTarget(mode, value) {
  if (mode === 'card') return document.getElementById('card-' + value);
  // A row's node key is its server key, with "#n" added when two rows share it.
  if (mode === 'row') return chatEl.querySelector('[data-key="' + CSS.escape(value) + '"], [data-key="' + CSS.escape(value + '#1') + '"]');
  return chatEl.querySelector('[data-message-id="' + CSS.escape(value) + '"]');
}
// The first reply that presented a design card: {key, member}, from rows this page already holds (the full chat fallback).
function localMockupTarget(member) {
  // Like the compact projection: a card introduced by a version without a reply keeps its legacy home; reuse never moves it.
  const g = data?.gallery, src = g?.sources?.[member], from = src && g.versions.find((v) => v.id === src);
  if ((data?.mockup_replies || []).length && !from?.reply_id && (data.cards || []).some((c) => c.id === member)) return null;
  const reply = (data?.mockup_replies || []).find((r) => (r.mockup_reply.members || []).includes(member));
  return reply ? { key: reply.key, member } : null;
}
// Selects a member inside a group node that is already drawn.
function selectInGroup(node, member) {
  const occ = node.querySelector('[data-group]')?.dataset.group || node.dataset.group;
  const item = occ && node.querySelector('.mg-item[data-member="' + CSS.escape(member) + '"]');
  if (!item) return;
  groupPicks.set(occ, member);
  item.click();
}
export async function focusChatTarget(mode, value, defaultGallery = false, search = null) {
  if (!data) return null;
  let mockupTarget = null;
  let comparisonEntry = null;
  let comparisonKey = null;
  if (mode === 'card' || (mode === 'row' && value.startsWith('comparison:'))) {
    for (const row of data._timelineCards || fallbackTimeline(data)) {
      if (row.kind !== 'comparison') continue;
      const entry = row.comparison.entries.find((candidate) => mode === 'card'
        ? candidate.built?.card?.id === value : row.id + ':' + candidate.id === value);
      if (entry) {
        comparisonEntry = entry.id;
        comparisonKey = row.id;
        break;
      }
    }
  }
  if (mode === 'card' && data?.gallery) {
    const gallery = data.gallery;
    const member = gallery.aliases?.[value] || value;
    if (!compactView) mockupTarget = localMockupTarget(member);
    const legacyHere = !compactView && !mockupTarget;
    const versions = [...gallery.versions].reverse();
    const version = versions.find((v) => v.members.includes(member));
    if (defaultGallery) setGallerySelection(galleryDefault(gallery));
    else if (legacyHere && version) setGallerySelection({ version: version.id, index: version.members.indexOf(member) });
    else if (legacyHere && gallery.earlier?.members.includes(member)) setGallerySelection({ version: 'earlier', index: gallery.earlier.members.indexOf(member) });
    if (legacyHere && (defaultGallery || version || gallery.earlier?.members.includes(member))) {
      updateGallery(true);
      value = gallery.anchor;
    }
  }
  const token = setNavigationToken(navigationToken + 1);
  if (search && (!search.current() || compactView?.revision !== search.snapshot.revision || compactLatest?.page.revision !== search.snapshot.revision || compactView?.cutoff !== search.snapshot.import_identity)) return null;
  let node = comparisonKey ? chatTarget('row', comparisonKey) : mockupTarget ? chatTarget('row', mockupTarget.key) : mode === 'card' && data?.gallery?.anchor === value && !compactView ? chatEl.querySelector('[data-key=gallery]') : chatTarget(mode, value);
  const wanted = mode === 'card' && data?.gallery ? (data.gallery.aliases?.[value] || value) : null;
  if ((!node || (compactView && wanted && data.gallery.members[wanted])) && compactView) {
    const cutoff = compactView.cutoff;
    supersedeView();
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        const out = await compactPage(mode, value);
        if (search && (cutoffOf(out) !== cutoff || out.page.revision !== search.snapshot.revision || compactView?.revision !== search.snapshot.revision || compactLatest?.page.revision !== search.snapshot.revision)) search.stale = true;
        if (token !== navigationToken || compactView?.cutoff !== cutoff || (search && (!search.current() || search.stale))) return null;
        if (cutoffOf(out) === cutoff && (!search || out.page.revision === search.snapshot.revision) && out.page.revision === compactLatest?.page.revision &&
            compactView.revision === compactLatest.page.revision) {
          supersedeView();
          installView(pageView(out));
          render({ keepPlace: true });
          if (out.comparison_target) {
            const target = out.comparison_target;
            comparisonEntry = target.entry?.id || target.entry;
            node = chatTarget('row', target.key || 'comparison:' + target.group);
          } else if (out.mockup_target) {
            mockupTarget = out.mockup_target;
            node = chatTarget('row', out.mockup_target.key);
          } else {
            if (!defaultGallery && out.gallery_target) setGallerySelection({ version: out.gallery_target.version, index: out.gallery_target.index });
            node = out.gallery_target || (defaultGallery && out.gallery) ? chatEl.querySelector('[data-key=gallery]') : chatTarget(mode, value);
            updateGallery(true);
          }
          break;
        }
        if (attempt === 2) throw new Error('The thread changed while opening the entry. Please try again.');
        await poll(true);
        if (token !== navigationToken || compactView?.cutoff !== cutoff || (search && !search.current())) return null;
      }
    } catch (e) {
      if (token === navigationToken && !search) showError('Could not open the chat entry: ' + e.message);
    }
  }
  if (!node && mode === 'card' && data?.gallery && token === navigationToken && !chatEl.querySelector('[data-key=gallery]')) {
    // No legacy row to land on: the card still names a saved version, so open exactly that version and screen in the overlay.
    const g = data.gallery, member = g.aliases?.[value] || value;
    const v = [...g.versions].reverse().find((x) => x.members.includes(member));
    if (v) { openMockups({ version: v.id, member, opener: null }); return overlay?.dialog || null; }
  }
  if (!node || token !== navigationToken || (search && !search.current())) return null;
  if (comparisonEntry) {
    selectInGroup(node, comparisonEntry);
    const item = node.querySelector('.mg-item[aria-current="true"]');
    if (item && !item.closest('[hidden]')) node = item;
  } else if (mockupTarget) {
    selectInGroup(node, mockupTarget.member);
    node = node.querySelector('.mg-item[aria-current="true"]') || node.querySelector('.mg-eyebrow') || node;
  } else if (node.dataset.key === 'gallery') node = node.querySelector('.gallery-heading');
  if (!node.matches('button')) node.tabIndex = -1;
  node.focus({ preventScroll: true });
  node.scrollIntoView({ block: 'center' });
  syncJump();
  return node;
}
export let initialHash = true;
export function setInitialHash(value) { return initialHash = value; }
export function followChatHash() {
  if (!data) return;
  // `#mockups-<screen>` is where a full-size picture returns to the Mockups overlay.
  const overlayHash = /^#mockups(?:-(.+))?$/.exec(location.hash);
  if (overlayHash) {
    let member = null, version = null;
    try { const [m, v] = (overlayHash[1] || '').split('&version='); member = m ? decodeURIComponent(m) : null; version = v ? decodeURIComponent(v) : null; } catch { /* no member */ }
    history.replaceState(null, '', location.pathname + location.search);
    openMockups({ member, version, opener: null });
    return;
  }
  const match = /^#(card|message|aside|row)-(.+)$/.exec(location.hash);
  if (!match) return;
  let target, member = null;
  try {
    const [raw, picked] = match[2].split('&member=');
    target = decodeURIComponent(raw); if (picked) member = decodeURIComponent(picked);
  } catch { return; }
  if (match[1] === 'aside') window.WCAside?.openByNumber(target);
  else if (match[1] === 'row') void focusChatTarget('row', target).then((node) => { const row = member && node && node.closest('[data-key]'); if (row) selectInGroup(row, member); });
  else void focusChatTarget(match[1] === 'message' ? 'item' : 'card', target);
}

export function startSearch() {
  searchJumps.prepend(searchOpen);
  searchOpen.addEventListener('click', openSearch);
  $('thread-search-close').addEventListener('click', closeSearch);
  searchPanel.addEventListener('keydown', (event) => { if (event.key === 'Escape') { event.preventDefault(); if (!searchForeground()) closeSearch(); } });
  searchInput.addEventListener('input', () => { invalidateSearch(); searchResults.replaceChildren(); searchMessage(''); });
  $('thread-search-form').addEventListener('submit', (event) => { event.preventDefault(); void runSearch(); });
}

export function startChatFocus() {
  window.WCChatFocus = focusChatTarget;
  window.addEventListener('hashchange', () => { setNavigationToken(navigationToken + 1); followChatHash(); });
}
