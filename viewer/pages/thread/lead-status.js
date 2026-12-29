// Lead waiting or gone, helper strip
import { PROVIDER_LABEL, splitProviders, API, id, T, $, deadEl, el, button, post } from './page.js';
import { data, sigs, thread, leads, frozen, liveLead, leadSession, followUpdateOf } from './thread-data.js';
import { showError, chatPlace, restorePlace } from './layout.js';
import { startError, setStartError } from './messages.js';
import { archiveBusy } from './archive.js';
import { baseRetrying } from './stub.js';
import { pressing, press } from './card-actions.js';
import { refreshLocalDisplays, poll } from './refresh.js';

const waitEl = $('lead-wait');

export let accountNames = null;   // account id -> name, from /settings; null until fetched

// ---- head ----
let leadStep = null;
export function workingLabel(t) {
  const lead = leadSession();
  const name = (t.project_lead ? t.title : t.lead_name) || 'The lead';
  return leadStep && leadStep.name === lead?.name && !lead.turn_ended && leadStep.turn === lead.turn_started_at
    ? name + ' · ' + leadStep.label : name + ' is working';
}

export function renderDead() {
  const t = thread();
  const followUpdate = followUpdateOf();
  const followRecovery = followUpdate?.resume_chat || followUpdate?.state === 'recovering';
  if (liveLead()) setStartError('');
  // The hub keeps the latest published start failure on the thread, so it shows again after a
  // reload and wins over this tab's own older one; a failure never published stays local.
  const lastLead = leads().at(-1);
  const shownError = (t.first_start_waiting && !lastLead?.live && lastLead?.status === 'failed' && lastLead.error) || (t.lead_start_error && t.lead_start_error.message) || startError || '';
  // A project lead that was never started has not stopped; one that failed to start has.
  const dead = !t.archived && !frozen() && !t.restart_pending && !t.restart_start_wait && !followRecovery && !t.base_problem && !baseRetrying
    && (leads().length > 0 || t.imported || t.assistant || shownError) && !liveLead();
  deadEl.hidden = !dead;
  if (!dead) return;
  deadEl.textContent = '';
  deadEl.appendChild(el('p', '', 'The lead has stopped.'));
  const failed = el('p', 'dead-error'); failed.setAttribute('role', 'alert'); failed.hidden = !shownError;
  if (shownError) failed.textContent = 'Could not start the lead: ' + shownError;
  deadEl.appendChild(button('Restart lead', 'primary', async () => {
    failed.hidden = true;
    const card = data.cards.find(c => c.reason === 'lead_restart' && !c.answered && !c.retracted_at && !c.replaced);
    if (card) { await press(card, 'stop-and-restart'); return; }
    try { await post(T + '/restart'); await poll(); } catch (e) {
      // Shown in the sticky box too: the page's error banner may be scrolled out of sight.
      showError('Restart failed: ' + e.message); failed.textContent = 'Restart failed: ' + e.message; failed.hidden = false;
    }
  }, Boolean(data.cards.some(c => c.reason === 'lead_restart' && !c.answered && !c.retracted_at && !c.replaced && (c.restarting || pressing[c.id])) || archiveBusy())));
  deadEl.appendChild(failed);
}

// One line above the pinned cards while the live lead is waiting for room or rate-limited.
function clock(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : d.toLocaleDateString([], { weekday: 'short' }) + ' ' + time;
}
export function waitingLine() {
  const lead = leads().filter((s) => s.live || s.status === 'waiting').pop();
  if (thread().restart_start_wait) return thread().restart_start_wait;
  if (thread().restart?.state === 'pending' && thread().restart.waiting_kind === 'start_problem') return thread().restart.waiting_reason || '';
  if (!lead) return '';
  if (lead.status === 'waiting' && lead.waiting_kind === 'start_problem') return lead.waiting_reason || '';
  if (lead.status === 'waiting' && lead.waiting_for_sign_in) return 'Waiting for sign-in';
  if (lead.status === 'waiting' && lead.waiting_until) {
    if (lead.waiting_reason && lead.waiting_reason.endsWith(' is left out in Settings')) return lead.waiting_reason + '. Turn it back on under Settings → AI providers.';
    if (lead.waiting_reason && lead.waiting_reason.endsWith('in Settings → Models')) return lead.waiting_reason + '.';
    // The provider the wait is pinned to, else the lead's, else the thread's; none set → room.
    const provider = [lead.waiting_provider, lead.provider, thread().provider].find((p) => PROVIDER_LABEL[p]);
    if (!provider) return 'Waiting for room, about ' + clock(lead.waiting_until);
    const label = PROVIDER_LABEL[provider];
    if (splitProviders.has(provider) || lead.waiting_quota_pool) {
      if (Number.isFinite(Date.parse(lead.waiting_blocked_until))) return 'Waiting for ' + label + ' to refill, about ' + clock(lead.waiting_blocked_until);
      if (Number.isFinite(Date.parse(lead.waiting_retry_at))) return 'Waiting for ' + label + '. Retrying about ' + clock(lead.waiting_retry_at) + '.';
      return lead.waiting_reason ? lead.waiting_reason.replace(/\.$/, '') + '.' : 'Waiting for ' + label + ' quota.';
    }
    return 'Waiting for ' + label + ' to refill, about ' + clock(lead.waiting_until);
  }
  if (lead.live && lead.limited_until && Date.parse(lead.limited_until) > Date.now()) {
    return 'Waiting for ' + ((accountNames && accountNames[lead.account]) || lead.account || 'the account') + ' to refill, about ' + clock(lead.limited_until);
  }
  return '';
}
export async function loadAccountNames() {
  try {
    const res = await fetch(API + '/settings/account-names');
    if (!res.ok) return;
    const out = await res.json();
    accountNames = Object.fromEntries((out.accounts || []).map((a) => [a.id, a.display_name || a.name]));
    sigs.wait = null; refreshLocalDisplays();
  } catch (e) { accountNames = {}; }
}
export function renderWait() {
  const lead = leads().at(-1);
  const lines = [[waitingLine(), ''], [lead?.note, 'dim'], [thread().first_start_waiting && lead?.queue?.some(q => q.source === 'user') ? 'Your message is saved and will be sent when a lead starts.' : '', 'dim']].filter(([text]) => text);
  waitEl.hidden = !lines.length;
  waitEl.textContent = '';
  for (const [text, cls] of lines) { if (waitEl.hasChildNodes()) waitEl.appendChild(document.createElement('br')); waitEl.appendChild(el('span', cls, text)); }
}

// ---- Helper agents strip, inside the composer ----
// Its own read-only route, fetched on the chat poller's tick whether or not the chat came back 304.
// A failed fetch keeps the last strip; nothing is shown as an error. The chat never waits for it.
const helpersEl = $('helpers'), helpersToggle = $('helpers-toggle'), helpersSummary = $('helpers-summary'), helpersList = $('helpers-list');
const HELPERS_KEY = 'wc-helpers-open:' + id;
let helpers = [], helpersSig = null, helpersFetching = false, helpersSeq = 0;
let helpersOpen = false;
const LAUNCH_STEP = 'Waiting for launch confirmation';
const ACCOUNT_STEP = 'Waiting for an account';
function helperElapsed(since) {
  const t = Date.parse(since); if (!Number.isFinite(t)) return '';
  const m = Math.max(0, Math.floor((Date.now() - t) / 60000));
  return m < 1 ? '<1m' : m < 60 ? m + 'm' : Math.floor(m / 60) + 'h ' + (m % 60) + 'm';
}
// Counts: working = working or waiting on its own children (the route only lists those), held = a start
// waiting for an account. Launch confirmation has its own count. Any other not-started helper is a row in the expanded list only, not in the summary.
function helperSummary() {
  const open = helpers.filter((h) => !h.stuck);
  const working = open.filter((h) => h.state === 'working' || h.state === 'waiting');
  const confirming = open.filter((h) => h.state === 'not-started' && h.step === LAUNCH_STEP);
  const held = open.filter((h) => h.state === 'not-started' && h.step === ACCOUNT_STEP);
  const problems = open.filter((h) => h.state === 'not-started' && h.waiting_kind === 'start_problem');
  const stuck = helpers.filter((h) => h.stuck);
  const parts = [];
  if (working.length) parts.push(working.length + (working.length === 1 ? ' agent working' : ' agents working'));
  if (confirming.length) parts.push(confirming.length + ' waiting for launch confirmation');
  if (held.length) parts.push(held.length + ' waiting for an account');
  if (problems.length) parts.push(problems.length + " can't start");
  if (stuck.length) parts.push(stuck.length + ' may be stuck');
  // The latest step belongs to the helper that began its turn last among those actually working.
  let latest = null, latestAt = -Infinity;
  for (const h of open) {
    if (h.state !== 'working') continue;
    const at = Date.parse(h.since), rank = Number.isFinite(at) ? at : -Infinity;
    if (!latest || rank >= latestAt) { latest = h; latestAt = rank; }
  }
  return { text: parts.join(' · '), step: latest && latest.step || '', stuck: stuck.length > 0 };
}
function helperHref(h) { return '/wheelchair/app/agents?lead=' + encodeURIComponent(id) + '&agent=' + encodeURIComponent(h.name); }
// The strip belongs to a thread that is open, not in a lead handoff (the composer is hidden then) and lists a live
// session other than a lead. Read from the chat's own data each time, so it follows the chat at once.
function helpersEligible() {
  const t = data && data.thread;
  return !!t && !t.archived && !t.handoff_op && (t.sessions || []).some((s) => s.live && s.role !== 'lead');
}
// Forgets every helper and refuses any answer still in flight.
function dropHelpers() {
  helpersSeq++; helpers = []; helpersSig = null;
  if (helpersEl.hidden) return;
  const place = chatPlace();
  helpersEl.hidden = true; helpersList.textContent = ''; helpersSummary.textContent = '';
  if (place.near) window.scrollTo(0, document.body.scrollHeight); else restorePlace(place);
}
function renderHelpers() {
  if (!helpersEligible() || !helpers.length) { dropHelpers(); return; }
  const sum = helperSummary();
  const sig = JSON.stringify([helpersOpen, helpers.map((h) => [h.name, h.title, h.role, h.state, h.step, h.waiting_kind, h.since, h.stuck && h.stuck.reason])]);
  if (sig === helpersSig && !helpersEl.hidden) { for (const n of helpersList.querySelectorAll('[data-since]')) n.textContent = helperElapsed(n.dataset.since); return; }
  const place = chatPlace();
  const focusName = document.activeElement && helpersList.contains(document.activeElement) ? document.activeElement.dataset.name : null;
  const keepTop = helpersList.scrollTop;
  helpersSig = sig;
  helpersEl.hidden = false;
  helpersEl.classList.toggle('amber', sum.stuck);
  const dot = helpersToggle.querySelector('.hdot'); dot.classList.toggle('stuck', sum.stuck);
  helpersSummary.textContent = '';
  helpersSummary.appendChild(el('b', '', sum.text));
  if (sum.step) helpersSummary.appendChild(el('em', '', ' · ' + sum.step));
  // With no summary text the toggle would have no accessible name, so it gets one; a populated summary names it.
  if (sum.text || sum.step) helpersToggle.removeAttribute('aria-label');
  else helpersToggle.setAttribute('aria-label', 'Show helper agents');
  helpersToggle.setAttribute('aria-expanded', helpersOpen ? 'true' : 'false');
  helpersList.hidden = !helpersOpen;
  helpersList.textContent = '';
  for (const h of helpers) {
    const row = el('a', 'hrow' + (h.stuck ? ' stuck' : ''));
    row.href = helperHref(h); row.dataset.name = h.name;
    row.appendChild(el('i', 'hdot' + (h.stuck ? ' stuck' : '')));
    const text = el('div', 'htext'); text.appendChild(el('b', '', h.title || h.name));
    if (h.step) text.appendChild(el('span', '', h.step));
    row.appendChild(text);
    row.appendChild(el('span', 'hrole', h.role || ''));
    if (h.stuck) row.appendChild(el('span', 'hbadge', h.stuck.reason || 'May be stuck'));
    else { const tm = el('span', 'htime', helperElapsed(h.since)); tm.dataset.since = h.since || ''; row.appendChild(tm); }
    row.appendChild(el('span', 'hchev', '›'));
    helpersList.appendChild(row);
  }
  helpersList.scrollTop = keepTop;
  if (focusName) { const again = [...helpersList.children].find((r) => r.dataset.name === focusName); if (again) again.focus({ preventScroll: true }); }
  if (place.near) window.scrollTo(0, document.body.scrollHeight); else restorePlace(place);
}
// Called from every chat render: the strip leaves with the last live helper, an archive or a handoff, and an
// answer already on its way back cannot bring it back.
export function syncHelpers() { if (!helpersEligible()) dropHelpers(); }
export async function pollHelpers() {
  if (!data || !data.thread) return;
  const lead = leadSession();
  const activeLead = lead?.live && lead.transport === 'native' && lead.turn_ended === false && !thread().archived;
  if (!helpersEligible() && !activeLead) { leadStep = null; dropHelpers(); return; }
  if (helpersFetching) return;
  helpersFetching = true; const seq = ++helpersSeq;
  try {
    const res = await fetch(T + '/helpers');
    if (!res.ok) return;
    const out = await res.json();
    if (activeLead && leadSession()?.name === lead.name && leadSession().turn_started_at === lead.turn_started_at) {
      leadStep = out?.lead_step ? { ...out.lead_step, turn: lead.turn_started_at } : null;
      const label = workingLabel(thread());
      if ($('working-label').textContent !== label) {
        $('working-label').textContent = label;
        $('working').setAttribute('aria-label', label);
      }
    }
    if (seq !== helpersSeq || !out || !Array.isArray(out.helpers)) return;
    // The chat may have changed while this was in flight: read what it says now, not what it said at the start.
    if (!helpersEligible()) { dropHelpers(); return; }
    helpers = out.helpers.filter((h) => h && typeof h.name === 'string');
    renderHelpers();
  } catch (e) { /* keep the last strip */ }
  finally { helpersFetching = false; }
}

export function startHelpers() {
  try { helpersOpen = sessionStorage.getItem(HELPERS_KEY) === '1'; } catch (e) { /* storage blocked */ }
  helpersToggle.addEventListener('click', () => {
    helpersOpen = !helpersOpen;
    try { sessionStorage.setItem(HELPERS_KEY, helpersOpen ? '1' : '0'); } catch (e) { /* storage blocked */ }
    renderHelpers();
  });
}
