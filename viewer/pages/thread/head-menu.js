// Menu, Stop, verification, group
import { API, T, $, headEl, el, button, post, wideScreen } from './page.js';
import { sigs, thread, special, frozen } from './thread-data.js';
import { renderHead } from './head.js';
import { archiveAsk, exportAsk, setArchiveAsk, setExportAsk } from './archive.js';
import { setPanel } from './files.js';
import { render, poll } from './refresh.js';
import { reopenLinearHandoff } from './linear-handoff.js';

export let groupSaving = false;
export let groupSeq = 0;
export let groupError = '';
export let verifySaving = false;  // a verification change is in flight
export let verifySeq = 0;         // bumped around each change, so a poll that overlaps one never undoes it
export let verifyError = '';
export let menuOpen = false;      // the header's action menu
export function writeMenuOpen(value) { return menuOpen = value; }
export let stoppingTurn = '';     // key of the lead turn whose Stop request is on its way
export let stopError = null;      // {key, text}: why Stop was refused for that turn, shown in the menu
let headDirty = false;     // a header redraw waiting for the Verification picker to lose focus
export function setHeadDirty(value) { return headDirty = value; }
export let pointerDownInHead = false;
let pressedMenuAction = false; // that pointer went down on ⋯, a menu action, or outside the open menu
let verifyRefocus = false; // Verification had focus when its change was sent

export async function stopTurn(key) {
  stoppingTurn = key; stopError = null; renderHead();
  try { await post(T + '/stop-turn', { turn_key: key }); }
  catch (error) { stopError = { key, text: 'Not stopped: ' + error.message }; setMenuOpen(true); }
  await poll(true);
  if (stoppingTurn === key) { stoppingTurn = ''; render(); }
}

// ---- head: verification level ----
const LEVELS = { full: 'Full', quick: 'Quick', skip: 'Skip' };
// The control sits under the menu's own "Verification" label; "(default)" marks a level inherited from the project.
export function verificationControl(t) {
  const amber = t.effective_verification === 'quick' || t.effective_verification === 'skip';
  const select = el('select', 'btn small verify-select' + (amber ? ' amber' : ''));
  select.id = 'verification';
  select.setAttribute('aria-label', 'Verification');
  const option = (value, text) => { const o = el('option', '', text); o.value = value; select.appendChild(o); };
  option('', (LEVELS[t.project_verification] || 'Full') + ' (default)');
  for (const [value, label] of Object.entries(LEVELS)) option(value, label);
  select.value = t.verification || '';
  select.disabled = !!t.verification_locked || verifySaving;
  if (t.verification_locked) select.title = t.archived ? 'Archived' : frozen() ? 'Handoff in progress' : 'Locked while verifying';
  else select.title = t.verification ? 'Set for this thread' : "Inherited from the project's default";
  select.addEventListener('change', () => setVerification(select.value));
  select.dataset.headFocus = 'verification';
  // After the tick the new focus is in place, so the redraw can keep it.
  select.addEventListener('blur', () => { if (!pointerDownInHead) setTimeout(flushHead, 0); });
  return select;
}
async function setVerification(value) {
  verifyRefocus = !!document.activeElement && document.activeElement.id === 'verification';
  verifySaving = true; verifyError = ''; verifySeq++;
  const t = thread();
  const before = { verification: t.verification, effective_verification: t.effective_verification };
  Object.assign(t, { verification: value || null, effective_verification: value || t.project_verification || 'full' });
  renderHead();
  // The picker is disabled while saving: park focus on something that stays focusable.
  let parked = null;
  if (verifyRefocus) {
    parked = menuOpen ? 'head-menu' : 'menu-toggle';
    focusHead(parked);
  }
  let failed = false;
  try {
    const res = await fetch(T + '/verification', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ verification: value || null }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
    Object.assign(thread(), { verification: out.verification, project_verification: out.project_verification, effective_verification: out.effective_verification, verification_locked: out.verification_locked });
  } catch (e) {
    failed = true;
    Object.assign(thread(), before);
    verifyError = 'Verification not changed: ' + e.message;
  }
  verifySaving = false; verifySeq++;
  if (groupFocused() || holdingMenuAction()) headDirty = true; else renderHead();
  if (failed) setMenuOpen(true); // the reason is inside the menu
  const select = $('verification');
  const active = document.activeElement;
  if (verifyRefocus && select && !select.disabled && active && headEl.contains(active) && active.dataset.headFocus === parked) select.focus({ preventScroll: true });
  verifyRefocus = false;
  // A refusal usually means the thread moved on (verifying, handed off): read it again.
  if (failed) poll();
}

export async function setGroup(value) {
  const t = thread(); const before = { ...t.board };
  const refocus = groupFocused();
  let failed = false;
  groupSaving = true; groupError = ''; groupSeq++;
  t.board = { ...t.board, group: value === 'none' ? null : value, group_explicit: true };
  renderHead();
  try {
    const res = await fetch(API + '/boards/items/' + encodeURIComponent(t.id), { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ machine: t.machine, project: t.project, group: value === 'none' ? null : value }) });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
  } catch (e) { failed = true; t.board = before; groupError = 'Group not changed: ' + e.message; }
  groupSaving = false; groupSeq++;
  if (document.activeElement?.id === 'verification' || holdingMenuAction()) headDirty = true; else renderHead();
  if (failed) setMenuOpen(true);
  const select = $('thread-group');
  // While saving, renderHead parks focus on the menu; only take it back from there.
  if (refocus && select && !select.disabled && document.activeElement?.id === 'head-menu') select.focus({ preventScroll: true });
}

// ---- head: focus, the action menu, deferred redraws ----
export function focusHead(key) {
  const target = headEl.querySelector('[data-head-focus="' + key + '"]');
  if (target) target.focus({ preventScroll: true });
  return !!target && document.activeElement === target;
}
export function groupFocused() { return document.activeElement?.id === 'thread-group'; }
export function setMenuOpen(open) {
  if (!open && !menuOpen) return;
  menuOpen = open;
  if (open) { setPanel(false); if (window.WCVoice) window.WCVoice.refresh(); if (wideScreen.matches) window.WCAside?.closeList(); }
  else {
    const asking = archiveAsk || exportAsk;
    setArchiveAsk(false); setExportAsk(false);
    if (asking) { sigs.head = null; if (groupFocused()) headDirty = true; else renderHead(); }
  }
  const menu = $('head-menu'); if (menu) menu.classList.toggle('menu-open', menuOpen);
  const toggle = $('head-menu-toggle'); if (toggle) toggle.setAttribute('aria-expanded', String(menuOpen));
  if (!menuOpen && menu?.contains(document.activeElement)) focusHead('menu-toggle');
}
export function flushHead() {
  if (!headDirty || pointerDownInHead || (document.activeElement && document.activeElement.id === 'verification') || groupFocused()) return;
  sigs.head = null; renderHead();
}
// A redraw now, even a save finishing, would swallow a menu action or the click closing the menu.
export function holdingMenuAction() { return pointerDownInHead && pressedMenuAction; }
// Held until after the click, so a redraw never removes the control being pressed.
const pointerReleased = () => { if (pointerDownInHead) setTimeout(() => { pointerDownInHead = false; flushHead(); }, 0); };
// After the tick: redrawing during the click would detach the link and cancel its navigation.
export const closeMenuSoon = () => setTimeout(() => setMenuOpen(false), 0);
export function menuDot() { const dot = el('span', 'menu-dot amber'); dot.setAttribute('aria-hidden', 'true'); return dot; }
export function headControl(node, key) { node.dataset.headFocus = key; return node; }
export function menuToggle(t) {
  const toggle = headControl(button('\u22ef', 'btn small head-menu-toggle', () => setMenuOpen(!menuOpen)), 'menu-toggle');
  toggle.id = 'head-menu-toggle';
  toggle.setAttribute('aria-controls', 'head-menu');
  toggle.setAttribute('aria-expanded', String(menuOpen));
  updateMenuIndicator(toggle, special(t) ? null : t.effective_verification);
  return toggle;
}
function updateMenuIndicator(toggle, level) {
  const hints = [];
  if (level === 'quick' || level === 'skip') hints.push('Verification: ' + LEVELS[level]);
  toggle.title = ['Thread actions', ...hints].join(' \u00b7 ');
  toggle.setAttribute('aria-label', toggle.title);
  const dot = toggle.querySelector('.menu-dot');
  if (hints.length && !dot) toggle.appendChild(menuDot());
  if (!hints.length && dot) dot.remove();
}

export function startHeadMenu() {
  headEl.addEventListener('pointerdown', (e) => {
    pointerDownInHead = true;
    pressedMenuAction = !!e.target.closest('#head-menu-toggle, #head-menu button:not(:disabled), #head-menu a[href]') || (menuOpen && !e.target.closest('#head-menu'));
  });
  window.addEventListener('pointerup', pointerReleased, true);
  window.addEventListener('pointercancel', pointerReleased, true);
  // composedPath: Export, Archive and Cancel redraw the header, detaching their own target.
  document.addEventListener('click', (e) => {
    if (!menuOpen) return;
    if (e.composedPath().some((n) => n.id === 'head-menu' || n.id === 'head-menu-toggle')) return;
    setMenuOpen(false);
  });
}

export function linearHandoffMenuAction() {
  return headControl(button('Reopen Linear handoff', 'small menu-sep', () => {
    setMenuOpen(false);
    reopenLinearHandoff();
  }), 'linear-handoff');
}
