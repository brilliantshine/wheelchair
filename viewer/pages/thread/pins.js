// Pinned strip, package data
import { API, id, pinnedEl, el, button, icon, ICON } from './page.js';
import { data, sigs, thread, sinceImport } from './thread-data.js';
import { renderCard } from './cards.js';
import { deferredLabel, pinnedCard, savedListTitle } from './cards-plan.js';
import { progressWords, roundName } from './cards-progress.js';
import { render } from './refresh.js';

const PINNED_KINDS = ['offer', 'idea', 'next_round', 'deferred', 'approval', 'progress'];

export let packageSummaries = [];
export let packageSummariesLoaded = false;
let packageSummariesLoading = false;
let packageStages = {};

// Whether the pinned strip is folded to one line. A per-viewer convenience, so it lives in
// this browser only; storage that throws (private window, blocked site data) just means open.
const PINS_KEY = 'wheelchair.pinsFolded';
export let pinsFolded = false;

export const openMerged = () => !thread().archived && data.cards.some((c) => c.kind === 'merged' && !c.answered && !c.retracted_at);

// One short label per pin, for the folded strip.
function pinLabel(card) {
  if (card.kind === 'offer') return card.answered ? 'Planning offer' : 'Planning offer: needs you';
  if (card.kind === 'approval') return card.answered ? 'Plan approved' : 'Plan approved: needs you';
  if (card.kind === 'next_round') return 'Next round: ' + card.title;
  if (card.kind === 'deferred' && card.saved) return savedListTitle(card);
  if (card.kind === 'deferred') return deferredLabel(card) + ' · ' + (card.bullets || []).length + ((card.bullets || []).length === 1 ? ' thing' : ' things');
  if (card.kind === 'idea') {
    const n = (card.bullets || []).length;
    return 'Your idea · ' + n + (n === 1 ? ' thing' : ' things');
  }
  if (card.kind === 'progress') {
    if (card.stage === 'review' || card.stage === 'verify') {
      const words = progressWords(card);
      return words.label + ' · ' + words.text + (card.choice_waiting ? ': choice for you' : '');
    }
    return 'Building ' + card.done + ' of ' + card.total + (card.choice_waiting ? ': choice for you' : '');
  }
  return card.kind;
}

export function renderPinned() {
  const prevList = pinnedEl.querySelector('.pin-list');
  const prevScrollTop = prevList ? prevList.scrollTop : 0;
  pinnedEl.textContent = '';
  const order = Object.fromEntries(PINNED_KINDS.map((kind, i) => [kind, i]));
  const pins = data.pinned.map(pinnedCard)
    .filter((c) => c.kind in order && sinceImport(c.created_at || c.at) && !(c.saved && openMerged())).sort((a, b) => order[a.kind] - order[b.kind]);
  pinnedEl.classList.toggle('folded', pinsFolded);
  const summary = packageSummaries.find(x => x.id === id);
  let roadmap = null;
  if (summary?.package) {
    roadmap = el('div', 'card package-roadmap'); const heading = el('div', 'package-roadmap-heading'); heading.append(el('h3', '', 'Roadmap'), el('span', 'dim', summary.package.items.filter(i => ['merged', 'archived'].includes(i.state)).length + ' of ' + summary.package.items.length + ' done')); roadmap.append(heading, el('div', 'dim', 'Members in roadmap order'));
    for (const [index, item] of summary.package.items.entries()) {
      const member = packageSummaries.find(x => x.id === item.thread_id);
      const state = item.state === 'waiting' ? 'Waiting on #' + item.waiting_on : ({not_started:'Not started', stopped:'Stopped', merged:'Merged', archived:'Archived', away:'On another machine'})[item.state] || (item.stage && ({idea:'Idea', planning:'Planning', review:'Review', ready:'Ready to build', building:'Building', verifying:'Verifying', verified:'Verified', awaiting_done:'Awaiting Done', done:'Done', merged:'Merged'}[item.stage] || item.stage)) || (member?.status ? (member.status.label || 'Not started') : member?.done_card ? 'Done' : packageStages[item.thread_id] || ({building:'Building', verifying:'Verifying', verified:'Verified'})[member?.progress_stage] || 'Idea');
      const row = el('div', 'package-roadmap-row' + (item.state === 'archived' ? ' package-roadmap-archived' : '')); const tone = state === 'Done' || state === 'Merged' ? 'good' : (state || '').startsWith('Waiting') ? 'warn' : ['Building', 'Planning', 'Review', 'Verifying', 'Verified', 'Awaiting Done'].includes(state) ? 'accent' : 'muted'; row.append(el('span', 'package-roadmap-number', String(index + 1).padStart(2, '0')), el('span', 'package-roadmap-title', item.title), el('span', 'package-roadmap-state ' + tone, state));
      if (item.thread_id) { const link = el('a', '', 'Open'); link.href = '/wheelchair/app/thread?id=' + encodeURIComponent(item.thread_id); row.appendChild(link); } roadmap.appendChild(row);
    }
  }
  if (!pins.length && !roadmap) return;
  const bar = el('div', 'pin-bar');
  const label = el('span', 'pin-bar-label');
  label.appendChild(icon(ICON.pin, 12));
  const pinned = 'Pinned' + (thread().round ? ' · ' + roundName(thread().round) : '');
  label.appendChild(document.createTextNode(' ' + (pinsFolded ? [...(thread().round ? [pinned] : []), ...(roadmap ? ['Roadmap'] : []), ...pins.map(pinLabel)].join(' · ') : pinned)));
  const toggle = button(pinsFolded ? 'Show' : 'Hide', 'link pin-toggle', () => {
    pinsFolded = !pinsFolded;
    try { localStorage.setItem(PINS_KEY, pinsFolded ? '1' : '0'); } catch (e) { /* this page only */ }
    sigs.pinned = null; render();
  });
  toggle.setAttribute('aria-expanded', String(!pinsFolded));
  bar.append(label, toggle);
  pinnedEl.appendChild(bar);
  if (pinsFolded) return;
  if (roadmap) pinnedEl.appendChild(roadmap);
  const list = el('div', 'pin-list');
  for (const live of pins) { const n = renderCard(live, { inPinned: true }); if (n) list.appendChild(n); }
  pinnedEl.appendChild(list);
  list.scrollTop = prevScrollTop;
}

function relatedPackageIds(t, list) {
  const ids = new Set([id]);
  if (t.package_of) ids.add(t.package_of);
  if (t.package && Array.isArray(t.package.items)) {
    for (const item of t.package.items) {
      const tid = item && (item.thread_id || item.thread);
      if (tid) ids.add(tid);
    }
  }
  for (const x of list || []) {
    if (x.id === id && x.package && Array.isArray(x.package.items)) {
      for (const item of x.package.items) {
        const tid = item && (item.thread_id || item.thread);
        if (tid) ids.add(tid);
      }
    }
    if (x.id === t.package_of || x.package_of === id) ids.add(x.id);
  }
  return ids;
}
function pickRelatedStages(stages, relIds) {
  const out = {};
  for (const tid of [...relIds].sort()) if (tid in stages) out[tid] = stages[tid];
  return out;
}
export async function refreshPackageInfo(t, renderOnChange) {
  if (!(t.package || t.package_of)) return;
  if (!packageSummariesLoading) {
    packageSummariesLoading = true;
    fetch(API + '/threads?view=list').then(async (summaryResponse) => {
      if (!summaryResponse.ok) { packageSummariesLoading = false; return; }
      const next = (await summaryResponse.json()).threads || [];
      const relIds = new Set([...relatedPackageIds(t, packageSummaries), ...relatedPackageIds(t, next)]);
      const related = (list) => (list || []).filter((x) => relIds.has(x.id));
      const changed = JSON.stringify(related(next)) !== JSON.stringify(related(packageSummaries)) || !packageSummariesLoaded;
      packageSummaries = next;
      packageSummariesLoaded = true;
      packageSummariesLoading = false;
      if (changed) {
        sigs.head = null; sigs.pinned = null;
        if (data) render({ skipChat: true });
      }
    }).catch(() => { packageSummariesLoading = false; /* keep the last package data; the next poll retries */ });
  }
  try {
    const featureResponse = await fetch(API + '/features');
    if (featureResponse.ok) {
      const features = await featureResponse.json();
      const nextStages = {};
      for (const key of ['idea', 'planning', 'review', 'ready', 'building', 'verifying', 'done']) {
        for (const f of features[key] || []) nextStages[f.id] = f.label || (key === 'ready' ? 'Ready to build' : key[0].toUpperCase() + key.slice(1));
      }
      const relIds = relatedPackageIds(t, packageSummaries);
      const stagesChanged = JSON.stringify(pickRelatedStages(packageStages, relIds)) !== JSON.stringify(pickRelatedStages(nextStages, relIds));
      packageStages = nextStages;
      if (stagesChanged) {
        sigs.pinned = null;
        if (renderOnChange && data) render({ skipChat: true });
      }
    }
  } catch { /* keep the last package data; the next poll retries */ }
}

export function startPins() {
  try { pinsFolded = localStorage.getItem(PINS_KEY) === '1'; } catch (e) { /* stays open */ }
}
