// Scroll place, sticky heights, jump buttons, side columns
import { id, $, errorEl, headEl, deadEl, pinnedEl, delegationBarEl, chatEl, shellEl, el, composerEl } from './page.js';
import { data, thread, sinceImport } from './thread-data.js';
import { compactBehind, navigationToken, compactLatest, compactView, pageView, installView, supersedeView, setNavigationToken } from './chat-view.js';
import { focusChatTarget } from './navigation.js';
import { render } from './refresh.js';

export const nearBottom = () => window.innerHeight + window.scrollY >= document.body.scrollHeight - 80;

const clearEdgeReveal = () => window.WCEdgeTabs.clearReveal();
let cachedThread = null;
export let isPersonalAssistant;
export function setIsPersonalAssistant(value) { return isPersonalAssistant = value; }
export let listCollapsed = false;
export const applyListCollapsed = (shut) => {
  const btn = $('list-collapse');
  shellEl.classList.toggle('list-collapsed', shut);
  btn.setAttribute('aria-expanded', String(!shut));
  btn.title = (shut ? 'Show ' : 'Hide ') + 'the thread list'; btn.setAttribute('aria-label', btn.title);
};
// Shows or hides the desktop Files column without touching what the reader saved; the toggle below saves.
export let applySideCollapsed = () => {};

// The banner sits above the chat: showing or clearing it moves everything below, so the
// reader's place is recorded first and put back after (a no-op when nothing changed).
export function showError(msg) {
  if (errorEl.hidden === !msg && errorEl.textContent === (msg || '')) return;
  const place = chatPlace();
  errorEl.hidden = !msg; errorEl.textContent = msg || '';
  restorePlace(place);
  markVisibleNotices();
  if (data) syncJump();
}
// Where the reader is in the chat: whether it is near the bottom, and the viewport offset of
// every chat entry on screen. Taken before anything above the chat changes in an update.
export function chatPlace(forceAnchor = false) {
  const near = nearBottom();
  const seen = [];
  // The sticky header, dead-lead bar and pins cover the top, and the composer covers the bottom: rows under them are not on screen.
  let covered = 0;
  for (const n of [headEl, delegationBarEl, deadEl, pinnedEl]) { if (n && !n.hidden) { const b = n.getBoundingClientRect(); if (b.height > 0) covered = Math.max(covered, b.bottom); } }
  const composer = $('composer');
  const cb = composer && !composer.hidden ? composer.getBoundingClientRect() : null;
  const visibleBottom = cb && cb.height > 0 ? Math.min(window.innerHeight, cb.top) : window.innerHeight;
  if ((!near || forceAnchor) && chatEl) for (const node of chatEl.children) {
    if (!node.dataset.key) continue;
    const r = node.getBoundingClientRect();
    if (r.bottom > covered && r.top < visibleBottom) seen.push([node.dataset.key, r.top, node.dataset.galleryAnchor]);
  }
  return { near, seen };
}
// Puts the first recorded entry that still exists back at its recorded offset; none left, no change.
export function restorePlace(place) {
  if (!place || place.near) return;
  const nodes = new Map(); for (const n of chatEl.children) if (n.dataset.key) nodes.set(n.dataset.key, n);
  for (const [key, top, galleryAnchor] of place.seen) {
    const node = nodes.get(key); if (!node || node.dataset.galleryAnchor !== galleryAnchor) continue;
    const drift = node.getBoundingClientRect().top - top;
    if (Math.abs(drift) >= 0.5) window.scrollBy(0, drift);
    return;
  }
}

export function syncStickyHeights() {
  const root = document.documentElement.style;
  root.setProperty('--head-h', headEl.getBoundingClientRect().height + 'px');
  root.setProperty('--delegation-h', (delegationBarEl.hidden ? 0 : delegationBarEl.getBoundingClientRect().height) + 'px');
  root.setProperty('--dead-h', deadEl.getBoundingClientRect().height + 'px');
  root.setProperty('--pins-h', pinnedEl.getBoundingClientRect().height + 'px');
  root.setProperty('--composer-h', composerEl.getBoundingClientRect().height + 'px');
}

export function noticeViewportTop() {
  let top = 0;
  for (const node of [headEl, delegationBarEl, deadEl, pinnedEl]) if (node && !node.hidden) top = Math.max(top, node.getBoundingClientRect().bottom);
  return top;
}
export function markVisibleNotices() {
  if (!data || !thread().assistant) return;
  const composer = $('composer'); const r = composer && !composer.hidden ? composer.getBoundingClientRect() : null;
  window.WCNotices.mark(id, chatEl, noticeViewportTop(), r && r.height ? Math.min(window.innerHeight, r.top) : window.innerHeight);
}

let decisionId;
export function setDecisionId(value) { return decisionId = value; }
const decisionJump = $('jump-decision');
const latestJump = $('jump-bottom');
export function isOpenDecision(card) {
  if (card.answered || card.retracted_at || !sinceImport(card.created_at || card.at)) return false;
  if (card.kind === 'command') return ['waiting', 'starting'].includes(card.state);
  if (card.kind === 'sudo') return card.state === 'waiting';
  return ['offer', 'question', 'approval', 'needs', 'reach', 'permit', 'linear_create'].includes(card.kind);
}
function decisionInChat() {
  return decisionId && chatEl.querySelector('[data-card="' + CSS.escape(decisionId) + '"]');
}
function cardInView(card, top, bottom) {
  if (!card) return false;
  const rect = card.getBoundingClientRect();
  return Math.min(rect.bottom, bottom) - Math.max(rect.top, top) >= Math.min(40, rect.height) && rect.height > 0;
}
export function syncJump() {
  const fromBottom = document.body.scrollHeight - (window.innerHeight + window.scrollY);
  latestJump.hidden = !compactBehind && fromBottom < window.innerHeight * 2;
  const chatCard = decisionInChat();
  if (!chatCard) { decisionJump.hidden = !decisionId; return; }
  const bottom = Math.min(window.innerHeight, composerEl.getBoundingClientRect().top);
  const pinnedCard = pinnedEl.querySelector('#card-' + CSS.escape(decisionId));
  const list = pinnedCard?.parentElement.getBoundingClientRect();
  decisionJump.hidden = cardInView(chatCard, noticeViewportTop(), bottom)
    || Boolean(list && cardInView(pinnedCard, list.top, Math.min(list.bottom, bottom)));
}

// Desktop mouse drag-to-resize for the files sidebar, bounded so it stays comfortable.
const colSideEl = shellEl && shellEl.querySelector('.col-side');

export function startColumns() {
  try {
    const cached = JSON.parse(sessionStorage.getItem('wheelchair.threadList') || 'null');
    if (cached && Array.isArray(cached.threads)) cachedThread = cached.threads.find((t) => t.id === id) || null;
  } catch (e) { /* no cache */ }
  isPersonalAssistant = Boolean(cachedThread && cachedThread.assistant);
  if (isPersonalAssistant) document.body.classList.add('personal-assistant-thread', 'assistant-thread');
  try { listCollapsed = localStorage.getItem('wheelchair.listCollapsed') === '1'; } catch (e) { /* stays open */ }
  applyListCollapsed(isPersonalAssistant ? false : listCollapsed);
  $('list-collapse').addEventListener('click', () => {
    if (isPersonalAssistant) return;
    listCollapsed = !shellEl.classList.contains('list-collapsed');
    applyListCollapsed(listCollapsed);
    try { localStorage.setItem('wheelchair.listCollapsed', listCollapsed ? '1' : '0'); } catch (e) { /* this page only */ }
    clearEdgeReveal();
    if (!listCollapsed) window.dispatchEvent(new Event('resize'));
  });
  {
    const btn = $('side-collapse');
    const apply = (shut) => {
      shellEl.classList.toggle('side-collapsed', shut);
      btn.setAttribute('aria-expanded', String(!shut));
      btn.title = (shut ? 'Show ' : 'Hide ') + 'the files panel'; btn.setAttribute('aria-label', btn.title);
    };
    applySideCollapsed = apply;
    let shut = false; try { shut = localStorage.getItem('wheelchair.sideCollapsed') === '1'; } catch (e) { /* stays open */ }
    apply(shut);
    btn.addEventListener('click', () => {
      const next = !shellEl.classList.contains('side-collapsed'); apply(next);
      try { localStorage.setItem('wheelchair.sideCollapsed', next ? '1' : '0'); } catch (e) { /* this page only */ }
      clearEdgeReveal();
      if (!next) window.dispatchEvent(new Event('resize'));
    });
  }
}

export function startStickyHeights() {
  syncStickyHeights();
  if (window.ResizeObserver) {
    const ro = new ResizeObserver(syncStickyHeights);
    for (const n of [headEl, delegationBarEl, deadEl, pinnedEl, composerEl]) ro.observe(n);
  } else window.addEventListener('resize', syncStickyHeights);
}

export function startNoticeMarks() {
  window.addEventListener('scroll', markVisibleNotices, { passive: true });
  window.addEventListener('resize', markVisibleNotices);
  document.addEventListener('visibilitychange', markVisibleNotices);
}

export function startJumps() {
  decisionJump.addEventListener('click', () => { if (decisionId) void focusChatTarget('card', decisionId); });
  latestJump.addEventListener('click', () => { setNavigationToken(navigationToken + 1); if (compactLatest && compactView && compactBehind) { supersedeView(); installView(pageView(compactLatest)); render(); } window.scrollTo({ top: document.body.scrollHeight, behavior: 'smooth' }); });
  window.addEventListener('scroll', syncJump, { passive: true });
  window.addEventListener('resize', syncJump);
  pinnedEl.addEventListener('scroll', syncJump, { capture: true, passive: true });
  // Images and embeds can grow the page after a chat render without firing a scroll event.
  if (window.ResizeObserver) new ResizeObserver(syncJump).observe(document.body);

  if (shellEl && colSideEl) {
    const WIDTH_KEY = 'wheelchair.sideWidth';
    const MIN_W = 250;
    const MAX_W = 400;
    const MID_MAX_W = 320;
    const maxForViewport = () => (window.innerWidth < 1100 ? MID_MAX_W : MAX_W);
    const clampW = (w) => Math.min(maxForViewport(), Math.max(MIN_W, Math.round(w)));
    const handle = el('div', 'col-side-resize');
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('aria-label', 'Resize files panel');
    handle.setAttribute('aria-valuemin', String(MIN_W));
    handle.setAttribute('aria-valuemax', String(MAX_W));
    handle.tabIndex = 0;
    handle.title = 'Drag to resize files panel (double-click to reset)';
    colSideEl.appendChild(handle);

    const defaultW = () => (window.innerWidth < 1100 ? 250 : 320);
    const syncAria = (w) => {
      handle.setAttribute('aria-valuemax', String(maxForViewport()));
      let cur = w;
      if (!cur) {
        const collapsed = shellEl.classList.contains('side-collapsed') && !document.body.classList.contains('aside-open');
        if (collapsed) {
          const inlineW = parseFloat(shellEl.style.getPropertyValue('--side-w'));
          cur = clampW(Number.isFinite(inlineW) ? inlineW : defaultW());
        } else {
          cur = clampW(colSideEl.getBoundingClientRect().width || defaultW());
        }
      }
      handle.setAttribute('aria-valuenow', String(Math.round(cur)));
    };
    const applyWidth = (w, persist) => {
      const clamped = clampW(w);
      shellEl.style.setProperty('--side-w', clamped + 'px');
      syncAria(clamped);
      if (persist) {
        try { localStorage.setItem(WIDTH_KEY, String(clamped)); } catch (e) { /* this page only */ }
      }
      return clamped;
    };
    const resetWidth = () => {
      shellEl.style.removeProperty('--side-w');
      try { localStorage.removeItem(WIDTH_KEY); } catch (e) { /* this page only */ }
      syncAria();
    };

    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      if (Number.isFinite(saved) && saved >= MIN_W && saved <= MAX_W) {
        shellEl.style.setProperty('--side-w', Math.round(saved) + 'px');
      }
    } catch (e) { /* default width */ }
    syncAria();

    let drag = null;
    const endDrag = () => {
      if (!drag) return;
      const finalW = drag.last;
      const pid = drag.pointerId;
      drag = null;
      handle.classList.remove('dragging');
      document.body.classList.remove('col-resizing');
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', endDrag);
      window.removeEventListener('pointercancel', endDrag);
      try { if (handle.hasPointerCapture(pid)) handle.releasePointerCapture(pid); } catch (err) { /* ignore */ }
      if (finalW !== null) {
        try { localStorage.setItem(WIDTH_KEY, String(finalW)); } catch (err) { /* this page only */ }
      }
    };
    const onMove = (e) => {
      if (!drag || e.pointerId !== drag.pointerId) return;
      drag.last = applyWidth(drag.startW + (drag.startX - e.clientX), false);
    };
    handle.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || (e.pointerType && e.pointerType !== 'mouse')) return;
      e.preventDefault();
      drag = { pointerId: e.pointerId, startX: e.clientX, startW: colSideEl.getBoundingClientRect().width, last: null };
      handle.classList.add('dragging');
      document.body.classList.add('col-resizing');
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', endDrag);
      window.addEventListener('pointercancel', endDrag);
    });
    handle.addEventListener('dblclick', resetWidth);
    handle.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        e.preventDefault();
        const cur = colSideEl.getBoundingClientRect().width;
        applyWidth(cur + (e.key === 'ArrowLeft' ? 16 : -16), true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        resetWidth();
      }
    });
    const sideCollapseBtn = $('side-collapse');
    if (sideCollapseBtn) sideCollapseBtn.addEventListener('click', () => syncAria());
    window.addEventListener('resize', () => syncAria());
  }
}
