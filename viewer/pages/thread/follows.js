// Followed threads, schedules, delegation bar
import { id, T, headEl, delegationBarEl, el } from './page.js';
import { data } from './thread-data.js';
import { syncStickyHeights } from './layout.js';
import { renderChat } from './chat.js';
import { poll } from './refresh.js';

export let delegationEpoch = 0;      // bumped when banner Stop succeeds; a read started before it is dropped

export let follows = [], followsLoaded = false, followsLoading = false, followsError = '', followsOpen = false, followsLoadedThread = null, followListSig = '', followStopping = {}, followsSeq = 0;
export function setFollowsLoadedThread(value) { return followsLoadedThread = value; }
export let delegationStopping = false, delegationStopError = '';
export const followWrap = el('div', 'follow-wrap');
const followBtn = el('button', 'follow-toggle');
const followList = el('div', 'follow-list');

export const scheduleWrap = el('div', 'schedule-wrap');
export let schedules;

export async function loadFollows(force = false) {
  if (!id || (!force && followsLoading)) return;
  const targetId = id;
  const seq = ++followsSeq;
  followsLoading = true;
  followsError = '';
  renderFollowControls();
  try {
    const res = await fetch(T + '/project-lead-follows');
    const out = await res.json().catch(() => ({}));
    if (id !== targetId || seq !== followsSeq) return;
    if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
    follows = Array.isArray(out.follows) ? out.follows : [];
    followsLoaded = true;
    followsError = '';
  } catch (e) {
    if (id !== targetId || seq !== followsSeq) return;
    followsError = e.message;
  } finally {
    if (seq === followsSeq) {
      followsLoading = false;
      renderFollowControls();
    }
  }
}
function closeFollows(restoreFocus) {
  if (!followsOpen) return;
  followsOpen = false;
  renderFollowControls();
  if (restoreFocus && followBtn.isConnected) followBtn.focus();
}
export function captureFollowFocus(active) {
  if (!active || !followWrap.contains(active)) return null;
  if (active === followBtn) return { kind: 'toggle' };
  if (active.classList.contains('follow-close')) return { kind: 'close' };
  if (active.classList.contains('follow-refresh')) return { kind: 'refresh' };
  if (active.classList.contains('follow-retry')) return { kind: 'retry' };
  if (active.classList.contains('follow-stop-btn')) return { kind: 'stop', threadId: active.dataset.threadId || '' };
  if (active.classList.contains('follow-row')) return { kind: 'row', href: active.getAttribute('href') };
  return { kind: 'any' };
}
export function restoreFollowFocus(hint) {
  if (!hint || !followWrap.isConnected) return;
  if (hint.kind === 'toggle') {
    if (!followBtn.disabled) followBtn.focus();
    return;
  }
  if (!followsOpen || followList.hidden) return;
  const closeBtn = followList.querySelector('.follow-close');
  const refreshBtn = followList.querySelector('.follow-refresh');
  const retryBtn = followList.querySelector('.follow-retry');
  let target = null;
  if (hint.kind === 'close') target = closeBtn;
  else if (hint.kind === 'refresh') target = refreshBtn && !refreshBtn.disabled ? refreshBtn : closeBtn;
  else if (hint.kind === 'retry') target = retryBtn && !retryBtn.disabled ? retryBtn : (followList.querySelector('a[href], button:not(:disabled)') || closeBtn);
  else if (hint.kind === 'stop') {
    const stops = Array.from(followList.querySelectorAll('.follow-stop-btn'));
    target = stops.find((b) => b.dataset.threadId === hint.threadId && !b.disabled) || followList.querySelector('a[href], button:not(:disabled)') || closeBtn;
  } else if (hint.kind === 'row') {
    const rows = Array.from(followList.querySelectorAll('.follow-row'));
    target = rows.find((r) => r.getAttribute('href') === hint.href) || rows[0] || closeBtn;
  } else {
    target = followList.querySelector('button:not(:disabled), a[href]') || closeBtn;
  }
  if (target && !target.disabled) target.focus();
}
async function stopFollowDelegation(targetThreadId) {
  if (!id || !targetThreadId || followStopping[targetThreadId]) return;
  followStopping[targetThreadId] = true;
  followsError = '';
  renderFollowControls();
  try {
    const res = await fetch(T + '/project-lead-delegation/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ thread: targetThreadId }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
    delete followStopping[targetThreadId];
    await loadFollows(true);
  } catch (e) {
    delete followStopping[targetThreadId];
    followsError = e.message;
    renderFollowControls();
  }
}
export function renderFollowControls(externalFocusHint) {
  followBtn.textContent = '';
  followBtn.append(document.createTextNode('Followed threads'));
  if (followsLoaded) followBtn.append(el('span', 'follow-count', String(follows.length)));
  followBtn.append(el('span', 'follow-caret', followsOpen ? '▴' : '▾'));
  followBtn.setAttribute('aria-expanded', String(followsOpen));
  followList.hidden = !followsOpen;
  if (!followsOpen) {
    followList.textContent = '';
    followListSig = '';
    return;
  }
  const nextSig = JSON.stringify([id, followsLoaded, followsLoading, followsError, follows, followStopping]);
  if (followListSig === nextSig) return;
  const focusHint = externalFocusHint !== undefined ? externalFocusHint : captureFollowFocus(document.activeElement);
  followListSig = nextSig;
  followList.textContent = '';
  const drivingCount = follows.filter((item) => item.delegation?.status === 'active').length;
  const listHead = el('div', 'follow-list-head');
  listHead.append(el('span', '', 'Followed threads'));
  const metaBox = el('span', 'follow-list-meta');
  if (followsLoaded) {
    const countText = follows.length + (follows.length === 1 ? ' thread' : ' threads') + (drivingCount ? ' · ' + drivingCount + ' driving' : '');
    metaBox.append(el('span', '', countText));
  }
  const refreshBtn = el('button', 'follow-refresh', '↻');
  refreshBtn.type = 'button'; refreshBtn.disabled = followsLoading;
  refreshBtn.setAttribute('aria-label', 'Refresh followed threads'); refreshBtn.title = 'Refresh followed threads';
  refreshBtn.addEventListener('click', () => loadFollows());
  const closeBtn = el('button', 'follow-close', '×');
  closeBtn.type = 'button'; closeBtn.setAttribute('aria-label', 'Close followed threads');
  closeBtn.addEventListener('click', () => closeFollows(true));
  metaBox.append(refreshBtn, closeBtn);
  listHead.append(metaBox);
  followList.append(listHead);
  if (followsLoading && !followsLoaded) {
    followList.append(el('div', 'follow-list-status', 'Loading followed threads…'));
  } else if (followsError) {
    const errBox = el('div', 'follow-list-error');
    errBox.setAttribute('role', 'alert');
    errBox.append(el('span', '', 'Could not load followed threads: ' + followsError));
    const retryBtn = el('button', 'follow-retry', 'Retry');
    retryBtn.type = 'button'; retryBtn.addEventListener('click', () => loadFollows());
    errBox.append(retryBtn);
    followList.append(errBox);
  } else if (followsLoaded && follows.length === 0) {
    const empty = el('div', 'follow-list-empty');
    empty.append(el('strong', '', 'No followed threads yet'), el('p', '', 'Ask the project lead to follow a thread in this project. It will appear here.'));
    followList.append(empty);
  } else if (followsLoaded) {
    for (const item of follows) {
      const activeDel = item.delegation?.status === 'active' ? item.delegation : null;
      if (activeDel) {
        const rowWrap = el('div', 'follow-item delegated');
        const link = el('a', 'follow-item-link follow-row');
        link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
        const top = el('div', 'follow-item-top');
        top.append(el('span', 'follow-item-title', item.title || item.id));
        const badge = el('span', 'badge driving');
        badge.append(el('span', 'dotmark blue'), document.createTextNode('Driving'));
        top.append(badge);
        const finish = el('div', 'follow-item-finish');
        finish.append(el('strong', '', 'Finish:'), document.createTextNode(' ' + activeDel.target_finish_label + (activeDel.boundary_note ? ' · ' + activeDel.boundary_note : '')));
        link.append(top, finish);
        const stopBtn = el('button', 'follow-stop-btn', followStopping[item.id] ? 'Stopping…' : 'Stop');
        stopBtn.type = 'button';
        stopBtn.dataset.threadId = item.id;
        stopBtn.disabled = Boolean(followStopping[item.id]);
        stopBtn.setAttribute('aria-label', 'Stop handoff for ' + (item.title || item.id));
        stopBtn.addEventListener('click', () => stopFollowDelegation(item.id));
        rowWrap.append(link, stopBtn);
        followList.append(rowWrap);
      } else {
        const rowWrap = el('div', 'follow-item compact');
        const link = el('a', 'follow-item-link follow-row');
        link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.id);
        link.append(el('span', 'follow-item-title', item.title || item.id), el('span', 'follow-only-pill', 'Following'));
        rowWrap.append(link, el('span', 'follow-arrow', '›'));
        followList.append(rowWrap);
      }
    }
  }
  if (focusHint && followWrap.isConnected) restoreFollowFocus(focusHint);
}

async function stopDelegationFromBanner() {
  if (!id || delegationStopping) return;
  delegationStopping = true;
  delegationStopError = '';
  renderDelegationBar();
  try {
    const res = await fetch(T + '/project-lead-delegation/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(out.detail || out.error || 'http ' + res.status);
    delegationEpoch++;
    if (data?.thread) data.thread.project_lead_delegation = null;
    delegationStopping = false;
    renderDelegationBar();
    syncStickyHeights();
    await poll(true);
  } catch (e) {
    delegationStopping = false;
    delegationStopError = e.message;
    renderDelegationBar();
  }
}
export function renderDelegationBar() {
  const t = data?.thread;
  const d = t && !t.project_lead && !t.assistant && t.project_lead_delegation?.status === 'active'
    ? t.project_lead_delegation
    : null;
  delegationBarEl.hidden = !d;
  delegationBarEl.textContent = '';
  if (!d) {
    delegationStopError = '';
    syncStickyHeights();
    return;
  }
  const inner = el('div', 'delegation-bar-inner');
  const info = el('div', 'delegation-info');
  const titleRow = el('div', 'delegation-title-row');
  const leadLink = el('a', 'delegation-lead');
  leadLink.href = '/wheelchair/app/thread?id=' + encodeURIComponent(d.project_lead_thread_id);
  const leadText = el('span', 'delegation-lead-text');
  leadText.append(document.createTextNode('Project lead is driving'), el('span', 'delegation-lead-phone', ' this thread'));
  leadLink.append(el('span', 'dotmark blue'), leadText);
  titleRow.append(leadLink, el('span', 'delegation-sep', '·'));
  const meta = el('div', 'delegation-meta');
  meta.append(el('span', 'delegation-target', 'Target: ' + (d.target_finish_label || '')));
  if (d.boundary_note) {
    meta.append(el('span', 'delegation-boundary', d.boundary_note));
  }
  if (delegationStopError) {
    meta.append(el('span', 'delegation-stop-error', delegationStopError));
  }
  info.append(titleRow, meta);
  const stopBtn = el('button', 'delegation-stop', delegationStopping ? 'Stopping…' : 'Stop handoff');
  stopBtn.type = 'button';
  stopBtn.disabled = delegationStopping;
  stopBtn.addEventListener('click', stopDelegationFromBanner);
  inner.append(info, stopBtn);
  delegationBarEl.append(inner);
  syncStickyHeights();
}

export function startDelegationBar() {
  delegationBarEl.id = 'delegation-bar';
  delegationBarEl.setAttribute('role', 'status');
  delegationBarEl.setAttribute('aria-label', 'Active project lead handoff');
  delegationBarEl.hidden = true;
  headEl.insertAdjacentElement('afterend', delegationBarEl);
}

export function startFollows() {
  followBtn.type = 'button';
  followBtn.setAttribute('aria-expanded', 'false'); followBtn.setAttribute('aria-controls', 'thread-follow-list');
  followList.id = 'thread-follow-list'; followList.hidden = true;
  followWrap.append(followBtn, followList);

  schedules = window.WCSchedules.create({ threadId: id, onOpen: () => closeFollows(false), onChange: () => queueMicrotask(() => { if (data) renderChat(); }) });
  window.wcThreadSchedules = schedules;
  scheduleWrap.append(schedules.button, schedules.panel);

  followBtn.addEventListener('click', () => {
    if (followsOpen) closeFollows(false);
    else {
      schedules.close(false);
      followsOpen = true;
      followListSig = '';
      renderFollowControls();
      loadFollows();
      const firstTarget = followList.querySelector('button:not([disabled]), a[href]');
      if (firstTarget) firstTarget.focus();
    }
  });
  document.addEventListener('click', (ev) => {
    if (!followsOpen) return;
    const path = ev.composedPath ? ev.composedPath() : [];
    if (path.includes(followWrap) || followWrap.contains(ev.target)) return;
    closeFollows(false);
  });
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && followsOpen && followWrap.isConnected && !followList.hidden) { ev.preventDefault(); closeFollows(true); }
  });
  window.addEventListener('focus', () => {
    if (data?.thread?.project_lead && (followsOpen || followsLoaded)) void loadFollows();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && data?.thread?.project_lead && (followsOpen || followsLoaded)) void loadFollows();
  });
}
