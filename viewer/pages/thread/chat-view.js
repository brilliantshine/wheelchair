// Which part of the chat is loaded
import { id, T, $, chatEl } from './page.js';
import { data, sigs, setData } from './thread-data.js';
import { chatPlace, restorePlace, markVisibleNotices } from './layout.js';
import { dismissedExposedWarnings } from './private-entry.js';
import { render } from './refresh.js';

// The displayed interval and the most recent server page have independent cursors.
export let compactView = null, compactLatest = null, compactBehind = false, viewEpoch = 0, navigationToken = 0, olderRequest = null, timelineVersion = 0;
export function setCompactView(value) { return compactView = value; }
export function setCompactLatest(value) { return compactLatest = value; }
export function setCompactBehind(value) { return compactBehind = value; }
export function setNavigationToken(value) { return navigationToken = value; }
let olderError = '';
export let sourceNotices = new Map(), sourceNoticeRevealed = new Set(), sourceNoticeLimit = 50, sourceNoticeRevision = null, sourceNoticeNext = 'start', sourceNoticeRequest = null, sourceNoticeVersion = 0;
const olderButton = $('load-older');
export const cutoffOf = (out) => JSON.stringify(out.thread.imported || null);
function projectedNotices(view) {
  const dates = view.rows.map((row) => row.item?.at || view.bodies[row.card_id]?.at || '').filter(Boolean);
  const first = dates[0], last = dates.at(-1);
  const eligible = [...sourceNotices.values()].filter((item) =>
    (!view.older || !first || item.at >= first) &&
    (!view.newer && !compactBehind || !last || item.at <= last));
  eligible.sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
  const history = eligible.filter((item) => !sourceNoticeRevealed.has(item.id));
  const visible = new Set(history.slice(-sourceNoticeLimit).map((item) => item.id));
  return { notices: [...sourceNotices.values()].filter((item) => sourceNoticeRevealed.has(item.id) || visible.has(item.id))
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)), remaining: history.length > sourceNoticeLimit };
}
export const comparisonOf = (row) => row.comparison || row.item?.comparison;
export const comparisonCard = (row) => ({
  id: row.key || 'comparison:' + comparisonOf(row).id,
  kind: 'comparison',
  comparison: comparisonOf(row),
  at: row.at || row.item?.at || comparisonOf(row).at,
});
function compactData(out, view) {
  const bodies = { ...view.bodies, ...out.card_bodies };
  const order = { ...view.order, ...out.card_order };
  let rows = view.rows, moreNotices = false;
  if (out.thread.assistant && sourceNotices.size) {
    const { notices, remaining } = projectedNotices(view);
    moreNotices = remaining;
    let next = 0;
    const noticeRow = (item) => ({ key: 'notice:' + item.id, item });
    rows = [];
    for (const row of view.rows) {
      const at = row.at || row.item?.at || comparisonOf(row)?.at || bodies[row.card_id]?.at || '';
      while (next < notices.length && notices[next].at < at) rows.push(noticeRow(notices[next++]));
      rows.push(row);
    }
    while (next < notices.length) rows.push(noticeRow(notices[next++]));
  }
  const items = rows.filter((row) => row.item && !comparisonOf(row)).map((row) => row.item);
  const timelineCards = rows.map((row) => {
    if (comparisonOf(row)) return comparisonCard(row);
    if (row.gallery) return { id: 'gallery', kind: 'gallery', at: out.gallery?.members[out.gallery.anchor]?.at };
    if (row.mockup_reply) return { id: row.key, kind: 'mockup_reply', reply: row.mockup_reply, at: row.at };
    return bodies[row.card_id];
  }).filter(Boolean);
  const keys = new Set(rows.map((r) => r.key));
  const pins = new Set(out.pinned);
  for (const [cardId, target] of Object.entries(out.replacement_targets || {})) {
    if (!keys.has(target) || dismissedExposedWarnings[target]) pins.add(cardId);
  }
  const ids = [...new Set([...timelineCards.filter((c) => c.kind !== 'gallery' && c.kind !== 'mockup_reply' && c.kind !== 'comparison').map((c) => c.id), ...out.active, ...pins])];
  ids.sort((a, b) => (order[a] ?? Infinity) - (order[b] ?? Infinity));
  return withArchiveFloor({ ...out, items, cards: ids.map((id) => bodies[id]).filter(Boolean), pinned: [...pins].map((id) => bodies[id]).filter(Boolean),
    _rows: rows, _moreNotices: moreNotices, _timelineCards: timelineCards, _activeCards: out.active.map((id) => bodies[id]).filter(Boolean) });
}
// An Archive the hub accepted for this tab stays in effect over any older chat result until a fresh read agrees.
export function withArchiveFloor(out) {
  const floor = window.WCArchiveFloor;
  if (!out || !out.thread || !floor) return out;
  const had = Boolean(floor.get(out.thread.id));
  const thread = floor.apply(out.thread);
  // The thread was reopened (a newer incarnation): the list must stop holding it archived too.
  if (had && !floor.get(out.thread.id)) setTimeout(() => window.dispatchEvent(new Event('wc-threads-refresh')), 0);
  return { ...out, thread };
}
export function pageView(out) { return { rows: out.page.rows, older: out.page.older, newer: out.page.newer, revision: out.page.revision, cutoff: cutoffOf(out), bodies: out.card_bodies, order: out.card_order }; }
export function joinLatest(view, latest) {
  const newest = new Set(latest.rows.map((row) => row.key));
  const overlap = view.rows.findIndex((row) => newest.has(row.key));
  if (overlap < 0) return null;
  return { ...view, rows: [...view.rows.slice(0, overlap), ...latest.rows], newer: latest.newer,
    bodies: { ...view.bodies, ...latest.bodies }, order: { ...view.order, ...latest.order } };
}
export function updateOlderButton(error = olderError) {
  olderError = error;
  const moreNotices = data?._moreNotices || (compactLatest?.notice_revision && sourceNoticeNext);
  olderButton.hidden = !compactView || !(compactView.older || moreNotices);
  olderButton.disabled = Boolean(olderRequest || (!compactView?.older && sourceNoticeRequest));
  olderButton.textContent = olderRequest ? 'Loading older messages…' : error ? 'Retry loading older messages' : 'Load older messages';
  olderButton.title = error;
}
export async function compactPage(mode, value) {
  const params = new URLSearchParams({ compact: '1', [mode]: value });
  const res = await fetch(T + '/chat?' + params);
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const error = new Error(out.detail || out.error || 'http ' + res.status); error.status = res.status; throw error; }
  return out;
}
export function installView(view) {
  if (compactView?.revision === view.revision) {
    const previous = new Map(compactView.rows.map((row) => [row.key, row]));
    view = { ...view, rows: view.rows.map((row) => previous.get(row.key) || row) };
  }
  if (compactView?.revision !== view.revision || compactView.rows.length !== view.rows.length ||
      compactView.rows.some((row, i) => row !== view.rows[i])) timelineVersion++;
  compactView = view;
  compactBehind = Boolean(view.newer || (compactLatest && view.rows.at(-1)?.key !== compactLatest.page.rows.at(-1)?.key));
  setData(compactData(compactLatest, view));
  updateOlderButton();
}
export function supersedeView() {
  olderRequest = null;
  updateOlderButton('');
  return ++viewEpoch;
}
async function loadOlder() {
  if (!compactView || olderRequest || (!compactView.older && sourceNoticeRequest)) return;
  navigationToken++;
  if (!compactView.older) {
    const place = chatPlace(true), epoch = viewEpoch;
    const previousLimit = sourceNoticeLimit;
    sourceNoticeLimit += 50;
    updateOlderButton('');
    try { await syncCompactNotices(true); }
    catch (e) {
      if (epoch === viewEpoch) {
        sourceNoticeLimit = previousLimit;
        updateOlderButton(e.message);
      }
      return;
    }
    if (!compactView || epoch !== viewEpoch) return;
    sourceNoticeVersion++; installView(compactView);
    sigs.chat = null; render({ keepPlace: true }); restorePlace({ ...place, near: false });
    return;
  }
  const request = { epoch: viewEpoch, before: compactView };
  olderRequest = request;
  let failure = '';
  updateOlderButton('');
  try {
    const out = await compactPage('older', request.before.older);
    const current = compactView;
    if (olderRequest !== request || request.epoch !== viewEpoch || current.older !== request.before.older ||
        cutoffOf(out) !== current.cutoff || out.page.revision !== current.revision) return;
    const place = chatPlace(true);
    const page = pageView(out), existing = new Set(current.rows.map((r) => r.key));
    installView({ ...current, rows: [...page.rows.filter((r) => !existing.has(r.key)), ...current.rows], older: page.older, bodies: { ...current.bodies, ...page.bodies }, order: { ...current.order, ...page.order } });
    sigs.chat = null; render({ keepPlace: true }); restorePlace({ ...place, near: false });
  } catch (e) { failure = e.message; }
  finally { if (olderRequest === request) { olderRequest = null; updateOlderButton(failure); } }
}
export async function refreshInterval(previous, latest, epoch) {
  const keys = previous.rows.map((r) => r.key);
  let anchor = null;
  for (const key of keys) {
    try { anchor = await compactPage('row', key); break; }
    catch (e) { if (e.status !== 404) throw e; }
  }
  if (!anchor) return null;
  if (epoch !== viewEpoch || cutoffOf(anchor) !== cutoffOf(latest) || anchor.page.revision !== latest.page.revision) return false;
  let view = pageView(anchor);
  const valid = (out) => epoch === viewEpoch && cutoffOf(out) === view.cutoff && out.page.revision === view.revision;
  // Walk both sides until all surviving old rows are covered, including insertions at seams.
  for (const direction of ['older', 'newer']) {
    let steps = 0;
    while (view[direction] && steps++ <= Math.ceil(keys.length / 50) + 1) {
      const present = new Set(view.rows.map((r) => r.key));
      const boundary = direction === 'older' ? keys.findIndex((k) => present.has(k)) : keys.findLastIndex((k) => present.has(k));
      if (direction === 'older' ? boundary <= 0 : boundary >= keys.length - 1) break;
      const out = await compactPage(direction, view[direction]);
      if (!valid(out)) return false;
      const page = pageView(out), have = new Set(view.rows.map((r) => r.key));
      const rows = page.rows.filter((r) => !have.has(r.key));
      view = { ...view, rows: direction === 'older' ? [...rows, ...view.rows] : [...view.rows, ...rows], [direction]: page[direction], bodies: { ...view.bodies, ...page.bodies }, order: { ...view.order, ...page.order } };
      if (!rows.length) break;
    }
  }
  return view;
}

export let noticeOpening = true;
export function setNoticeOpening(value) { return noticeOpening = value; }
export function resetCompactNotices() {
  sourceNotices = new Map();
  sourceNoticeRevealed = new Set();
  sourceNoticeLimit = 50;
  sourceNoticeRevision = null;
  sourceNoticeNext = 'start';
  sourceNoticeRequest = null;
  sourceNoticeVersion++;
}
export async function syncCompactNotices(loadHistory = false) {
  const revision = compactLatest?.notice_revision;
  if (!revision || !compactView || sourceNoticeRequest) return;
  const opening = noticeOpening;
  const seen = window.WCNotices.seen(id);
  const needsDiscovery = () => sourceNoticeNext && (loadHistory ? !projectedNotices(compactView).remaining : ![...sourceNoticeRevealed].some((key) => !seen.has(key)));
  if (revision === sourceNoticeRevision && !needsDiscovery()) return;
  const request = { cutoff: compactView.cutoff };
  const current = () => sourceNoticeRequest === request && compactView?.cutoff === request.cutoff;
  sourceNoticeRequest = request;
  updateOlderButton();
  let changed = false;
  try {
    if (sourceNoticeRevision && sourceNoticeRevision !== revision) {
      const out = await compactPage('notice_since', sourceNoticeRevision);
      if (!current()) return;
      if (out.reset) {
        sourceNotices.clear();
        sourceNoticeRevealed.clear();
        sourceNoticeNext = 'start';
        changed = true;
      } else {
        for (const key of out.removed) { changed = sourceNotices.delete(key) || changed; sourceNoticeRevealed.delete(key); }
        for (const item of out.notices) { sourceNotices.set(item.id, item); if (!seen.has(item.id)) sourceNoticeRevealed.add(item.id); changed = true; }
        if (sourceNoticeNext) sourceNoticeNext = 'start';
      }
      sourceNoticeRevision = out.notice_revision;
    }
    while (needsDiscovery()) {
      const out = await compactPage('notice_page', sourceNoticeNext);
      if (!current()) return;
      if (out.reset) { sourceNoticeNext = 'start'; break; }
      sourceNoticeNext = out.next;
      sourceNoticeRevision = out.notice_revision;
      for (const item of out.notices) {
        sourceNotices.set(item.id, item);
        if (!seen.has(item.id)) sourceNoticeRevealed.add(item.id);
        changed = true;
      }
    }
    if (changed && current()) {
      sourceNoticeVersion++;
      installView(compactView);
      render({ keepPlace: !opening });
    }
    if (opening && current() && (changed || !sourceNoticeNext)) {
      noticeOpening = false;
      const first = window.WCNotices.first(id, chatEl);
      if (first && document.visibilityState === 'visible' && !location.hash) first.scrollIntoView({ block: 'center' });
      markVisibleNotices();
    }
  } catch (e) {
    // The next poll can retry an interrupted discovery or delta.
    if (loadHistory && current()) throw e;
  } finally {
    if (sourceNoticeRequest === request) { sourceNoticeRequest = null; updateOlderButton(); }
  }
}

export function startOlderButton() {
  olderButton.addEventListener('click', loadOlder);
}
